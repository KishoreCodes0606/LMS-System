import { Router } from 'express';
import { z } from 'zod';
import type { SessionUser } from '../auth.js';
import { db, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { canAccessCourse, canManageClass, canReadClass, canSetUpSection, classReach, openSection, scopeFor } from '../services/access.js';
import {
  courseStudentIds,
  courseTeacherIds,
  enrolledStudentIds,
  notifyUsers,
  type NotificationInput,
  userIdsByRole,
} from '../services/notify.js';

export const noticesRouter = Router();
noticesRouter.use(authenticate);

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

/**
 * Two examinations may not share a room or a section at the same time.
 * The end time is derived from the start time plus the duration.
 */
async function assertExamSlotFree(
  examId: number | null,
  sectionId: number,
  examDate: string,
  startTime: string,
  durationMinutes: number,
  room: string | null,
): Promise<void> {
  const start = minutesOf(startTime);
  const end = start + durationMinutes;
  const rows = await db.all<{
    id: number;
    section_id: number;
    start_time: string;
    duration_minutes: number;
    room: string | null;
  }>(
    `SELECT id, section_id, start_time, duration_minutes, room FROM exams
      WHERE exam_date = ? AND (?::int IS NULL OR id <> ?::int)`,
    [examDate, examId, examId],
  );
  for (const row of rows) {
    const rowStart = minutesOf(row.start_time);
    const rowEnd = rowStart + Number(row.duration_minutes);
    if (start >= rowEnd || end <= rowStart) continue;
    if (Number(row.section_id) === sectionId) {
      throw new HttpError(409, 'This section already has an examination at that time');
    }
    if (room && row.room && room.trim().toLowerCase() === row.room.trim().toLowerCase()) {
      throw new HttpError(409, `Room ${room} is already used at that time`);
    }
  }
}

/** The teacher of the class, or whoever sets up the section, plans its examinations. */
async function assertCanSchedule(user: SessionUser, courseId: number, sectionId: number): Promise<void> {
  if ((await canManageClass(user, courseId, sectionId)) || (await canSetUpSection(user, sectionId))) return;
  throw new HttpError(403, 'Not your class');
}

const marksEntered = async (examId: number) => Boolean(await db.one('SELECT 1 AS ok FROM exam_results WHERE exam_id = ? AND marks IS NOT NULL LIMIT 1', [examId]));

async function notifyClass(authorId: number, courseId: number, sectionId: number, input: NotificationInput): Promise<void> {
  const people = new Set([...(await enrolledStudentIds(courseId, sectionId)), ...(await courseTeacherIds(courseId))]);
  people.delete(authorId);
  await notifyUsers([...people], input);
}

noticesRouter.get(
  '/announcements',
  asyncHandler(async (req, res) => {
    const scope = await scopeFor(req.user!);
    const ids = scope.courseIds.length ? scope.courseIds : [-1];
    const placeholders = ids.map(() => '?').join(',');
    const rows = await db.all(
      `SELECT a.*, u.full_name AS author_name, c.code AS course_code, c.title AS course_title, d.code AS department_code
         FROM announcements a
         JOIN users u ON u.id = a.author_id
         LEFT JOIN courses c ON c.id = a.course_id
         LEFT JOIN departments d ON d.id = a.department_id
        WHERE (
          (a.audience IN ('all','students') AND a.course_id IS NULL)
          OR (a.course_id IN (${placeholders}) AND (a.audience <> 'faculty' OR ?::text <> 'student'))
          OR (a.audience = 'faculty' AND ?::text IN ('teacher','hod','admin'))
          OR (a.audience = 'department' AND a.department_id = ?)
        )
        ORDER BY a.pinned DESC, a.published_at DESC
        LIMIT 100`,
      [...ids, req.user!.role, req.user!.role, req.user!.department_id ?? -1],
    );
    res.json({ announcements: rows });
  }),
);

noticesRouter.post(
  '/announcements',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(2).max(200),
        body: z.string().min(2).max(5000),
        audience: z.enum(['all', 'students', 'faculty', 'department']).default('all'),
        course_id: z.coerce.number().int().positive().nullable().optional(),
        department_id: z.coerce.number().int().positive().nullable().optional(),
        pinned: z.boolean().optional(),
      }),
      req.body,
    );
    if (body.course_id && !(await canAccessCourse(req.user!, body.course_id))) {
      throw new HttpError(403, 'You cannot post to this subject');
    }
    if (body.audience === 'department' && !body.department_id) {
      throw new HttpError(400, 'Choose a department for a department notice');
    }
    const departmentId =
      body.audience === 'department' ? body.department_id! : (body.department_id ?? req.user!.department_id ?? null);
    const id = await db.insert(
      `INSERT INTO announcements (author_id, title, body, audience, course_id, department_id, pinned)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user!.id,
        body.title,
        body.body,
        body.audience,
        body.course_id ?? null,
        departmentId,
        Boolean(body.pinned),
      ],
    );
    audit(req.user!.id, 'publish', 'announcement', id, body.title);

    const recipients = new Set<number>();
    if (body.audience === 'faculty' && body.course_id) {
      (await courseTeacherIds(body.course_id)).forEach((uid) => recipients.add(uid));
    } else if (body.audience === 'faculty') {
      (await userIdsByRole(['teacher', 'hod'], departmentId)).forEach((uid) => recipients.add(uid));
    } else if (body.audience === 'department') {
      (await userIdsByRole(['student', 'teacher', 'hod'], departmentId)).forEach((uid) => recipients.add(uid));
    } else if (body.course_id) {
      (await courseStudentIds(body.course_id)).forEach((uid) => recipients.add(uid));
      (await courseTeacherIds(body.course_id)).forEach((uid) => recipients.add(uid));
    } else {
      (await userIdsByRole(['student', 'teacher', 'hod'])).forEach((uid) => recipients.add(uid));
    }
    recipients.delete(req.user!.id);
    await notifyUsers([...recipients], {
      type: 'announcement',
      title: body.title,
      body: body.body.slice(0, 300),
      link: '/announcements',
      courseId: body.course_id ?? null,
      dedupeKey: `announcement-${id}`,
    });
    res.status(201).json({ id });
  }),
);

noticesRouter.put(
  '/announcements/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z
        .object({
          title: z.string().min(2).max(200).optional(),
          body: z.string().min(2).max(5000).optional(),
          audience: z.enum(['all', 'students', 'faculty', 'department']).optional(),
          course_id: z.coerce.number().int().positive().nullable().optional(),
          department_id: z.coerce.number().int().positive().nullable().optional(),
          pinned: z.boolean().optional(),
        })
        .refine((value) => Object.keys(value).length > 0, { message: 'No field was provided' }),
      req.body,
    );
    const row = await db.one<Record<string, unknown>>('SELECT * FROM announcements WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Announcement not found');
    if (req.user!.role !== 'admin' && Number(row.author_id) !== req.user!.id) {
      throw new HttpError(403, 'Only the author or an administrator can edit this notice');
    }
    if (body.course_id && !(await canAccessCourse(req.user!, body.course_id))) {
      throw new HttpError(403, 'You cannot post to this subject');
    }
    const audience = body.audience ?? String(row.audience);
    const departmentId =
      body.department_id !== undefined
        ? body.department_id
        : audience === 'department'
          ? (row.department_id as number | null)
          : (row.department_id as number | null);
    if (audience === 'department' && !departmentId) {
      throw new HttpError(400, 'Choose a department for a department notice');
    }

    await db.exec(
      `UPDATE announcements SET title = ?, body = ?, audience = ?, course_id = ?, department_id = ?, pinned = ?
        WHERE id = ?`,
      [
        body.title ?? String(row.title),
        body.body ?? String(row.body),
        audience,
        body.course_id !== undefined ? body.course_id : (row.course_id as number | null),
        departmentId,
        body.pinned ?? Boolean(row.pinned),
        id,
      ],
    );
    audit(req.user!.id, 'update', 'announcement', id, `was: ${String(row.title).slice(0, 120)}`);
    res.json({ ok: true });
  }),
);

noticesRouter.delete(
  '/announcements/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await db.one<{ author_id: number }>('SELECT author_id FROM announcements WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Announcement not found');
    if (req.user!.role !== 'admin' && row.author_id !== req.user!.id) {
      throw new HttpError(403, 'Only the author or an administrator can delete this notice');
    }
    await db.exec('DELETE FROM announcements WHERE id = ?', [id]);
    audit(req.user!.id, 'delete', 'announcement', id, '');
    res.json({ ok: true });
  }),
);

noticesRouter.get(
  '/exams',
  asyncHandler(async (req, res) => {
    // A student sees the published routine of their own class, staff the classes they may read.
    const reach =
      req.user!.role === 'student'
        ? {
            sql: `e.is_published AND EXISTS (SELECT 1 FROM enrollments en WHERE en.student_id = ? AND en.course_id = e.course_id
                    AND en.section_id = e.section_id AND en.status = 'active')`,
            params: [req.user!.id] as unknown[],
          }
        : classReach(req.user!, 'e');
    res.json({
      exams: await db.all(
        `SELECT e.*, c.code, c.title AS course_title, s.name AS section_name,
                (SELECT COUNT(*) FROM exam_results r WHERE r.exam_id = e.id AND r.marks IS NOT NULL) AS marks_entered
           FROM exams e JOIN courses c ON c.id = e.course_id JOIN sections s ON s.id = e.section_id
          WHERE ${reach.sql} AND ${openSection('s')} ORDER BY e.exam_date, e.start_time`,
        reach.params,
      ),
    });
  }),
);

noticesRouter.post(
  '/exams',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        course_id: z.coerce.number().int().positive(),
        section_id: z.coerce.number().int().positive(),
        exam_type: z.enum(['internal', 'midterm', 'end_semester', 'practical']),
        exam_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        start_time: z.string().regex(/^\d{2}:\d{2}$/),
        duration_minutes: z.coerce.number().int().min(15).max(300).default(120),
        max_marks: z.coerce.number().int().min(1).max(500).default(100),
        room: z.string().max(40).optional().default(''),
        instructions: z.string().max(2000).optional().default(''),
        is_published: z.boolean().optional().default(true),
      }),
      req.body,
    );
    await assertCanSchedule(req.user!, body.course_id, body.section_id);
    const semester = await db.one<{ semester_id: number }>('SELECT semester_id FROM sections WHERE id = ?', [
      body.section_id,
    ]);
    if (!semester) throw new HttpError(400, 'Section does not exist');
    await assertExamSlotFree(
      null,
      body.section_id,
      body.exam_date,
      body.start_time,
      body.duration_minutes,
      body.room || null,
    );
    const id = await db.insert(
      `INSERT INTO exams (course_id, section_id, semester_id, exam_type, exam_date, start_time,
         duration_minutes, max_marks, room, instructions, is_published, published_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        body.course_id,
        body.section_id,
        semester.semester_id,
        body.exam_type,
        body.exam_date,
        body.start_time,
        body.duration_minutes,
        body.max_marks,
        body.room,
        body.instructions,
        body.is_published,
        req.user!.id,
      ],
    );
    audit(
      req.user!.id,
      body.is_published ? 'publish' : 'draft',
      'exam',
      id,
      `${body.exam_type} on ${body.exam_date} at ${body.start_time}${body.is_published ? '' : ' (unpublished)'}`,
    );

    // A draft is nobody else's business until it is published.
    if (body.is_published) {
      await notifyClass(req.user!.id, body.course_id, body.section_id, {
        type: 'exam_scheduled',
        title: `Examination scheduled: ${body.exam_type.replace('_', ' ')}`,
        body: `${body.exam_date} at ${body.start_time}${body.room ? `, room ${body.room}` : ''} (${body.duration_minutes} minutes).`,
        link: '/exams',
        courseId: body.course_id,
        dedupeKey: `exam-${id}`,
      });
    }
    res.status(201).json({ id });
  }),
);

/** Edit an examination or change its publication state. Previous values are audited. */
noticesRouter.put(
  '/exams/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z
        .object({
          course_id: z.coerce.number().int().positive().optional(),
          section_id: z.coerce.number().int().positive().optional(),
          exam_type: z.enum(['internal', 'midterm', 'end_semester', 'practical']).optional(),
          exam_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          start_time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
          duration_minutes: z.coerce.number().int().min(15).max(300).optional(),
          max_marks: z.coerce.number().int().min(1).max(500).optional(),
          room: z.string().max(40).optional(),
          instructions: z.string().max(2000).optional(),
          is_published: z.boolean().optional(),
        })
        .refine((value) => Object.keys(value).length > 0, { message: 'No field was provided' }),
      req.body,
    );

    const exam = await db.one<Record<string, unknown>>('SELECT * FROM exams WHERE id = ?', [id]);
    if (!exam) throw new HttpError(404, 'Exam not found');
    const previousCourse = Number(exam.course_id);
    await assertCanSchedule(req.user!, previousCourse, Number(exam.section_id));

    const courseId = body.course_id ?? previousCourse;
    const sectionId = body.section_id ?? Number(exam.section_id);
    if (courseId !== previousCourse || sectionId !== Number(exam.section_id)) await assertCanSchedule(req.user!, courseId, sectionId);
    const moved = courseId !== previousCourse || sectionId !== Number(exam.section_id);
    if ((moved || (body.max_marks !== undefined && body.max_marks !== Number(exam.max_marks))) && (await marksEntered(id))) {
      throw new HttpError(409, 'Marks are already entered. The subject, section and maximum marks stay as they are.');
    }
    const section = await db.one<{ semester_id: number }>('SELECT semester_id FROM sections WHERE id = ?', [
      sectionId,
    ]);
    if (!section) throw new HttpError(400, 'Section does not exist');

    const examDate = body.exam_date ?? String(exam.exam_date);
    const startTime = body.start_time ?? String(exam.start_time);
    const duration = body.duration_minutes ?? Number(exam.duration_minutes);
    const room = body.room ?? (exam.room === null ? null : String(exam.room));
    await assertExamSlotFree(id, sectionId, examDate, startTime, duration, room);

    await db.exec(
      `UPDATE exams SET course_id = ?, section_id = ?, semester_id = ?, exam_type = ?, exam_date = ?,
              start_time = ?, duration_minutes = ?, max_marks = ?, room = ?, instructions = ?, is_published = ?
        WHERE id = ?`,
      [
        courseId,
        sectionId,
        section.semester_id,
        body.exam_type ?? String(exam.exam_type),
        examDate,
        startTime,
        duration,
        body.max_marks ?? Number(exam.max_marks),
        room,
        body.instructions ?? (exam.instructions === null ? null : String(exam.instructions)),
        body.is_published ?? Boolean(exam.is_published),
        id,
      ],
    );
    audit(
      req.user!.id,
      body.is_published === false ? 'unpublish' : 'update',
      'exam',
      id,
      `was: ${String(exam.exam_date)} ${String(exam.start_time)} room ${String(exam.room ?? '—')}, published ${String(exam.is_published)}`,
    );

    const visible = body.is_published ?? Boolean(exam.is_published);
    const rescheduled = examDate !== String(exam.exam_date) || startTime !== String(exam.start_time) || (room ?? '') !== String(exam.room ?? '') || duration !== Number(exam.duration_minutes);
    if (visible && (!exam.is_published || rescheduled)) {
      await notifyClass(req.user!.id, courseId, sectionId, {
        type: 'exam_scheduled',
        title: exam.is_published ? 'An examination was changed' : 'Examination routine published',
        body: `${examDate} at ${startTime}${room ? `, room ${room}` : ''}, ${duration} minutes.`,
        link: '/exams',
        courseId,
        dedupeKey: `exam-published-${id}-${examDate}-${startTime}-${room ?? ''}-${duration}`,
      });
    }

    res.json({ ok: true });
  }),
);

/** Marks entry for one examination. Only the course teacher or an administrator. */
noticesRouter.get(
  '/exams/:id/results',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const exam = await db.one<{
      id: number;
      course_id: number;
      section_id: number;
      exam_type: string;
      exam_date: string;
      max_marks: number;
      results_published: boolean;
    }>('SELECT * FROM exams WHERE id = ?', [id]);
    if (!exam) throw new HttpError(404, 'Exam not found');
    if (!(await canReadClass(req.user!, exam.course_id, exam.section_id))) throw new HttpError(403, 'Not your subject');
    const roster = await db.all(
      `SELECT u.id AS student_id, u.full_name, u.institutional_id, er.marks, er.graded_at
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
         LEFT JOIN exam_results er ON er.exam_id = ? AND er.student_id = u.id
        WHERE e.course_id = ? AND e.section_id = ? AND e.status IN ('active', 'completed') AND (u.status = 'active' OR er.id IS NOT NULL)
        ORDER BY u.full_name`,
      [id, exam.course_id, exam.section_id],
    );
    res.json({ exam, roster });
  }),
);

noticesRouter.put(
  '/exams/:id/results',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({
        records: z
          .array(
            z.object({
              student_id: z.coerce.number().int().positive(),
              marks: z.coerce.number().min(0).nullable(),
            }),
          )
          .max(500),
        publish: z.boolean().optional(),
      }),
      req.body,
    );
    const exam = await db.one<{ id: number; course_id: number; section_id: number; max_marks: number; exam_type: string; results_published: boolean }>(
      'SELECT * FROM exams WHERE id = ?',
      [id],
    );
    if (!exam) throw new HttpError(404, 'Exam not found');
    if (!(await canManageClass(req.user!, exam.course_id, exam.section_id))) throw new HttpError(403, 'Not your subject');

    const roster = await db.all<{ student_id: number }>(
      `SELECT student_id FROM enrollments
        WHERE course_id = ? AND section_id = ? AND status IN ('active', 'completed')`,
      [exam.course_id, exam.section_id],
    );
    const allowed = new Set(roster.map((row) => row.student_id));
    for (const record of body.records) {
      if (!allowed.has(record.student_id)) {
        throw new HttpError(400, 'Marks can only be entered for enrolled students');
      }
      if (record.marks !== null && record.marks > Number(exam.max_marks)) {
        throw new HttpError(400, `Marks cannot exceed ${exam.max_marks}`);
      }
    }

    await transaction(async (tx) => {
      for (const record of body.records) {
        if (record.marks === null) {
          await tx.exec('UPDATE exam_results SET marks = NULL, graded_by = ?, updated_at = now() WHERE exam_id = ? AND student_id = ?', [req.user!.id, id, record.student_id]);
          continue;
        }
        await tx.exec(
          `INSERT INTO exam_results (exam_id, student_id, marks, graded_by, graded_at, updated_at)
           VALUES (?, ?, ?, ?, now(), now())
           ON CONFLICT (exam_id, student_id)
           DO UPDATE SET marks = excluded.marks, graded_by = excluded.graded_by,
                         graded_at = now(), updated_at = now()`,
          [id, record.student_id, record.marks, req.user!.id],
        );
      }
      if (body.publish !== undefined) {
        await tx.exec('UPDATE exams SET results_published = ? WHERE id = ?', [body.publish, id]);
      }
    });

    audit(
      req.user!.id,
      body.publish ? 'publish' : 'exam_marks_save',
      'exam',
      id,
      `${body.records.length} records${body.publish === undefined ? '' : body.publish ? ', published' : ', unpublished'}`,
    );
    if (body.publish && !exam.results_published) {
      const marked = await db.all<{ student_id: number }>('SELECT student_id FROM exam_results WHERE exam_id = ? AND marks IS NOT NULL', [id]);
      await notifyUsers(marked.map((row) => row.student_id), {
        type: 'exam_result',
        title: 'Your exam marks are out',
        body: `The marks of the ${exam.exam_type.replace('_', ' ')} examination are published.`,
        link: '/results',
        courseId: exam.course_id,
        dedupeKey: `exam-result-${id}-${Date.now()}`,
      });
    }
    res.json({ ok: true, saved: body.records.length });
  }),
);

noticesRouter.delete(
  '/exams/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await db.one<{ course_id: number; section_id: number; exam_type: string; exam_date: string; is_published: boolean }>('SELECT * FROM exams WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Exam not found');
    await assertCanSchedule(req.user!, row.course_id, row.section_id);
    if (await marksEntered(id)) throw new HttpError(409, 'Marks are already entered for this examination, so it is part of the record.');
    await db.exec('DELETE FROM exams WHERE id = ?', [id]);
    audit(req.user!.id, 'delete', 'exam', id, `${row.exam_type} on ${row.exam_date}`);
    if (row.is_published) {
      await notifyClass(req.user!.id, row.course_id, row.section_id, {
        type: 'exam_scheduled',
        title: 'An examination was cancelled',
        body: `The ${row.exam_type.replace('_', ' ')} examination on ${row.exam_date} does not take place.`,
        link: '/exams',
        courseId: row.course_id,
        dedupeKey: `exam-cancelled-${id}`,
      });
    }
    res.json({ ok: true });
  }),
);
