import { Router } from 'express';
import { z } from 'zod';
import type { SessionUser } from '../auth.js';
import { db, isDuplicate, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { canAccessCourse, canManageClass, canReadClass, classReach, sameTerm, openSection } from '../services/access.js';
import { loadSettings } from '../services/settings.js';
import { buildPdf, sendPdf, type PdfLine } from '../services/pdf.js';

export const attendanceRouter = Router();
attendanceRouter.use(authenticate);

async function assertCanMark(user: SessionUser, courseId: number, sectionId: number): Promise<void> {
  if (!(await canManageClass(user, courseId, sectionId))) throw new HttpError(403, 'Only the teacher of this class can record attendance');
}

attendanceRouter.get(
  '/sessions',
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id);
    if (!courseId) throw new HttpError(400, 'course_id is required');
    if (!(await canAccessCourse(req.user!, courseId))) throw new HttpError(403, 'You cannot access this subject');
    const reach =
      req.user!.role === 'student'
        ? { sql: 'EXISTS (SELECT 1 FROM enrollments en WHERE en.student_id = ? AND en.course_id = cs.course_id AND en.section_id = cs.section_id)', params: [req.user!.id] }
        : classReach(req.user!, 'cs');
    const rows = await db.all(
      `SELECT cs.*, c.code, c.title, s.name AS section_name,
              (SELECT COUNT(a.id) FROM attendance a WHERE a.session_id = cs.id) AS marked
         FROM class_sessions cs
         JOIN courses c ON c.id = cs.course_id
         JOIN sections s ON s.id = cs.section_id
        WHERE cs.course_id = ? AND ${openSection('s')} AND ${reach.sql}
        ORDER BY cs.session_date DESC, cs.start_time`,
      [courseId, ...reach.params],
    );
    res.json({ sessions: rows });
  }),
);

attendanceRouter.post(
  '/sessions',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        course_id: z.coerce.number().int().positive(),
        section_id: z.coerce.number().int().positive(),
        session_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        start_time: z.string().regex(/^\d{2}:\d{2}$/).optional().default('10:00'),
        topic: z.string().max(200).optional().default(''),
      }),
      req.body,
    );
    await assertCanMark(req.user!, body.course_id, body.section_id);
    try {
      const id = await db.insert(
        `INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, topic)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [body.course_id, body.section_id, req.user!.id, body.session_date, body.start_time, body.topic],
      );
      audit(req.user!.id, 'create', 'class_session', id, body.session_date);
      res.status(201).json({ id });
    } catch (err) {
      if (!isDuplicate(err)) throw err;
      throw new HttpError(409, 'A session for this date and time already exists');
    }
  }),
);

attendanceRouter.get(
  '/sessions/:id/roster',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const session = await db.one<{ course_id: number; section_id: number; teacher_id: number }>(
      'SELECT * FROM class_sessions WHERE id = ?',
      [id],
    );
    if (!session) throw new HttpError(404, 'Session not found');
    if (!(await canReadClass(req.user!, session.course_id, session.section_id))) throw new HttpError(403, 'You cannot view this session');
    const rows = await db.all(
      `SELECT u.id AS student_id, u.full_name, u.institutional_id, a.status, a.marked_at
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
         LEFT JOIN attendance a ON a.session_id = ? AND a.student_id = u.id
        WHERE e.course_id = ? AND e.section_id = ? AND e.status IN ('active', 'completed') AND (u.status = 'active' OR a.id IS NOT NULL)
        ORDER BY u.full_name`,
      [id, session.course_id, session.section_id],
    );
    res.json({ session, roster: rows });
  }),
);

attendanceRouter.put(
  '/sessions/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({
        topic: z.string().max(200).optional(),
        status: z.enum(['scheduled', 'completed', 'cancelled']).optional(),
        records: z
          .array(
            z.object({
              student_id: z.coerce.number().int().positive(),
              status: z.enum(['present', 'absent', 'late', 'excused']),
            }),
          )
          .optional(),
      }),
      req.body,
    );
    const session = await db.one<{ course_id: number; section_id: number; status: string }>(
      'SELECT * FROM class_sessions WHERE id = ?',
      [id],
    );
    if (!session) throw new HttpError(404, 'Session not found');
    await assertCanMark(req.user!, session.course_id, session.section_id);

    const records = body.records ?? [];
    if (records.length) {
      const enrolled = await db.all<{ student_id: number }>(
        `SELECT student_id FROM enrollments
          WHERE course_id = ? AND section_id = ? AND status IN ('active', 'completed')`,
        [session.course_id, session.section_id],
      );
      const allowed = new Set(enrolled.map((e) => e.student_id));
      for (const record of records) {
        if (!allowed.has(record.student_id)) {
          throw new HttpError(400, 'Attendance can only be recorded for enrolled students');
        }
      }
    }

    await transaction(async (tx) => {
      if (body.topic !== undefined || body.status !== undefined) {
        // Only a real change is written: a reopened semester accepts attendance, but not new topics.
        await tx.exec(
          `UPDATE class_sessions SET topic = COALESCE(?::text, topic), status = COALESCE(?::text, status) WHERE id = ?
              AND (topic, status) IS DISTINCT FROM (COALESCE(?::text, topic), COALESCE(?::text, status))`,
          [body.topic ?? null, body.status ?? null, id, body.topic ?? null, body.status ?? null],
        );
      }
      for (const record of records) {
        await tx.exec(
          `INSERT INTO attendance (session_id, student_id, status, marked_by, marked_at)
           VALUES (?, ?, ?, ?, now())
           ON CONFLICT (session_id, student_id)
           DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by, marked_at = now()`,
          [id, record.student_id, record.status, req.user!.id],
        );
      }
      if (records.length && !body.status) {
        await tx.exec("UPDATE class_sessions SET status = 'completed' WHERE id = ? AND status <> 'completed'", [id]);
      }
    });
    audit(req.user!.id, 'attendance_save', 'class_session', id, `${records.length} records`);
    res.json({ ok: true, saved: records.length });
  }),
);

/**
 * Paged attendance history for the signed-in student. Filtering and paging both
 * happen in the database, so the page count is correct for the filtered set.
 */
attendanceRouter.get(
  '/attendance/me/records',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Math.min(10_000, Math.floor(Number(req.query.page) || 1)));
    const limit = Math.max(1, Math.min(100, Math.floor(Number(req.query.limit) || 20)));
    const courseId = Number(req.query.course_id) || null;
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from ?? '')) ? String(req.query.from) : null;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to ?? '')) ? String(req.query.to) : null;
    if (status && !['present', 'absent', 'late', 'excused'].includes(status)) {
      throw new HttpError(400, 'Unknown attendance status');
    }

    const filters: string[] = ['a.student_id = ?'];
    const params: Array<string | number> = [req.user!.id];
    if (courseId) {
      filters.push('cs.course_id = ?');
      params.push(courseId);
    }
    if (status) {
      filters.push('a.status = ?');
      params.push(status);
    }
    if (from) {
      filters.push('cs.session_date >= ?');
      params.push(from);
    }
    if (to) {
      filters.push('cs.session_date <= ?');
      params.push(to);
    }
    const where = `WHERE ${filters.join(' AND ')}`;

    const total = await db.one<{ n: number }>(
      `SELECT COUNT(*) AS n FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id ${where}`,
      params,
    );
    const totalRecords = Number(total?.n ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalRecords / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;

    const rows = await db.all(
      `SELECT a.id, a.status, a.marked_at, a.verification_method,
              cs.session_date, cs.start_time, cs.topic, c.id AS course_id, c.code, c.title,
              u.full_name AS teacher_name
         FROM attendance a
         JOIN class_sessions cs ON cs.id = a.session_id
         JOIN courses c ON c.id = cs.course_id
         JOIN users u ON u.id = cs.teacher_id
         ${where}
        ORDER BY cs.session_date DESC, cs.start_time DESC, a.id DESC
        LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );

    res.json({
      records: rows,
      page: safePage,
      limit,
      total: totalRecords,
      total_pages: totalPages,
      filters: { course_id: courseId, status, from, to },
    });
  }),
);

/** Student's own attendance summary across all enrolled courses. */
attendanceRouter.get(
  '/attendance/me',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    // Join the sessions of this enrolment first, then this student's own rows.
    // A course with no marked session still appears, with zero counts.
    const courses = await db.all<Record<string, number | string>>(
      `SELECT c.id, c.code, c.title,
              COUNT(a.id) AS eligible,
              SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END) AS present,
              SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END) AS late,
              SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END) AS absent,
              SUM(CASE WHEN a.status = 'excused' THEN 1 ELSE 0 END) AS excused
         FROM enrollments e
         JOIN courses c ON c.id = e.course_id
         LEFT JOIN class_sessions cs ON ${sameTerm('cs', 'e')} AND cs.status = 'completed'
         LEFT JOIN attendance a ON a.session_id = cs.id AND a.student_id = e.student_id
        WHERE e.student_id = ? AND e.status = 'active'
        GROUP BY c.id, c.code, c.title ORDER BY c.code`,
      [req.user!.id],
    );
    const history = await db.all(
      `SELECT a.status, a.marked_at, cs.session_date, cs.topic, c.code, c.title
         FROM attendance a
         JOIN class_sessions cs ON cs.id = a.session_id
         JOIN courses c ON c.id = cs.course_id
        WHERE a.student_id = ?
        ORDER BY cs.session_date DESC LIMIT 50`,
      [req.user!.id],
    );
    res.json({
      courses: courses.map((c) => ({
        ...c,
        percent: Number(c.eligible)
          ? Math.round(((Number(c.present) + Number(c.late)) / Number(c.eligible)) * 1000) / 10
          : null,
      })),
      history,
    });
  }),
);

/** A downloadable PDF of the signed-in student's own attendance. */
attendanceRouter.get(
  '/attendance/me/pdf',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id) || null;
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from ?? '')) ? String(req.query.from) : null;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to ?? '')) ? String(req.query.to) : null;

    const student = await db.one<{
      full_name: string;
      institutional_id: string;
      registration_number: string | null;
      department_name: string | null;
    }>(
      `SELECT u.full_name, u.institutional_id, u.registration_number, d.name AS department_name
         FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?`,
      [req.user!.id],
    );
    if (!student) throw new HttpError(404, 'Student not found');

    const filters: string[] = ['a.student_id = ?', "cs.status = 'completed'"];
    const params: Array<string | number> = [req.user!.id];
    // Without dates or a course the report covers the running semester, as every page does.
    if (!from && !to && !courseId) {
      filters.push(`EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = a.student_id AND e.status = 'active' AND ${sameTerm('cs', 'e')})`);
    }
    if (courseId) {
      filters.push('cs.course_id = ?');
      params.push(courseId);
    }
    if (from) {
      filters.push('cs.session_date >= ?');
      params.push(from);
    }
    if (to) {
      filters.push('cs.session_date <= ?');
      params.push(to);
    }
    const where = `WHERE ${filters.join(' AND ')}`;

    const rows = await db.all<{
      status: string;
      session_date: string;
      code: string;
      title: string;
      teacher_name: string;
    }>(
      `SELECT a.status, cs.session_date, c.code, c.title, u.full_name AS teacher_name
         FROM attendance a
         JOIN class_sessions cs ON cs.id = a.session_id
         JOIN courses c ON c.id = cs.course_id
         JOIN users u ON u.id = cs.teacher_id
         ${where}
        ORDER BY cs.session_date DESC, cs.start_time DESC LIMIT 3000`,
      params,
    );

    const present = rows.filter((row) => row.status === 'present').length;
    const late = rows.filter((row) => row.status === 'late').length;
    const absent = rows.filter((row) => row.status === 'absent').length;
    const excused = rows.filter((row) => row.status === 'excused').length;
    const eligible = rows.length;
    const percent = eligible ? Math.round(((present + late) / eligible) * 1000) / 10 : null;

    const lines: PdfLine[] = [
      { text: 'Bengal College of Engineering and Technology', bold: true, size: 15, gap: 6 },
      { text: 'Durgapur, West Bengal', size: 10, gap: 6 },
      { text: 'Attendance Report', bold: true, size: 13, gap: 12 },
      { text: `Name: ${student.full_name}`, gap: 4 },
      { text: `Roll number: ${student.institutional_id}`, gap: 4 },
    ];
    if (student.registration_number) {
      lines.push({ text: `Registration number: ${student.registration_number}`, gap: 4 });
    }
    lines.push(
      { text: `Department: ${student.department_name ?? '-'}`, gap: 4 },
      { text: `Period: ${from ?? 'all records'} to ${to ?? 'today'}`, gap: 4 },
      { text: `Eligible sessions: ${eligible}`, gap: 4 },
      { text: `Present: ${present}, Late: ${late}, Absent: ${absent}, Excused: ${excused}`, gap: 4 },
      { text: `Attendance: ${percent === null ? '-' : `${percent}%`} (present and late count as attended)`, gap: 12 },
      { text: 'Session records', bold: true, size: 12, gap: 8 },
    );

    if (!rows.length) lines.push({ text: 'No marked sessions in this period.', gap: 6 });
    for (const row of rows) {
      lines.push({
        text: `${row.session_date}  ${row.code} - ${row.title}  [${row.status}]  ${row.teacher_name}`,
        size: 9,
        gap: 3,
      });
    }
    lines.push({ text: 'Cancelled classes and unmarked sessions are not counted.', size: 8.5, gap: 4 });

    sendPdf(res, `attendance-${student.institutional_id}.pdf`, buildPdf('SmartLearn - Attendance report', lines));
  }),
);

/** One class as a register: students down the side, the latest class dates across. */
const REGISTER_CLASSES = 8;

attendanceRouter.get(
  '/attendance/register',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const courseId = intParam(String(req.query.course_id ?? ''));
    const sectionId = intParam(String(req.query.section_id ?? ''));
    if (!(await canReadClass(req.user!, courseId, sectionId))) throw new HttpError(403, 'This is not your class');
    const sessions = await db.all<{ id: number }>(
      `SELECT * FROM (
         SELECT id, session_date, start_time, topic, status FROM class_sessions
          WHERE course_id = ? AND section_id = ? AND status <> 'cancelled'
          ORDER BY session_date DESC, start_time DESC LIMIT ?
       ) latest ORDER BY session_date, start_time`,
      [courseId, sectionId, REGISTER_CLASSES],
    );
    // Totals cover every completed class, not only the dates shown.
    const students = await db.all<{ student_id: number }>(
      `SELECT u.id AS student_id, u.full_name, u.institutional_id,
              COUNT(a.id) AS marked,
              COUNT(a.id) FILTER (WHERE a.status IN ('present', 'late')) AS attended
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
         LEFT JOIN (attendance a JOIN class_sessions cs ON cs.id = a.session_id AND cs.status = 'completed')
                ON a.student_id = u.id AND ${sameTerm('cs', 'e')}
        WHERE e.course_id = ? AND e.section_id = ? AND e.status IN ('active', 'completed') AND u.status = 'active'
        GROUP BY u.id ORDER BY u.full_name`,
      [courseId, sectionId],
    );
    const marks = await db.all<{ session_id: number; student_id: number; status: string }>(
      'SELECT session_id, student_id, status FROM attendance WHERE session_id = ANY(?::int[])',
      [sessions.map((session) => session.id)],
    );
    const byStudent = new Map<number, Record<number, string>>();
    for (const mark of marks) {
      const row = byStudent.get(mark.student_id) ?? {};
      row[mark.session_id] = mark.status;
      byStudent.set(mark.student_id, row);
    }
    res.json({
      required_percent: (await loadSettings()).attendance_warning_percent,
      sessions,
      students: students.map((student) => ({ ...student, marks: byStudent.get(student.student_id) ?? {} })),
    });
  }),
);

attendanceRouter.get(
  '/attendance/class-history',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id);
    if (!courseId) throw new HttpError(400, 'course_id is required');
    if (!(await canAccessCourse(req.user!, courseId))) throw new HttpError(403, 'You cannot view this subject');
    const reach = classReach(req.user!, 'cs');
    const rows = await db.all(
      `SELECT cs.id, cs.session_date, cs.start_time, cs.topic, cs.status, s.name AS section_name,
              SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END) AS present,
              SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END) AS absent,
              SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END) AS late,
              COUNT(a.id) AS marked
         FROM class_sessions cs
         JOIN sections s ON s.id = cs.section_id
         LEFT JOIN attendance a ON a.session_id = cs.id
        WHERE cs.course_id = ? AND ${openSection('s')} AND ${reach.sql}
        GROUP BY cs.id, s.name ORDER BY cs.session_date DESC`,
      [courseId, ...reach.params],
    );
    res.json({ history: rows });
  }),
);
