import { Router } from 'express';
import { z } from 'zod';
import { db, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { canManageCourse, teacherSectionsForCourse } from '../services/access.js';

export const attendanceRouter = Router();
attendanceRouter.use(authenticate);

/** A teacher must own the class; HOD/admin oversee by department scope. */
async function assertCanMark(userId: number, sectionId: number, courseId: number, role: string): Promise<void> {
  if (role === 'admin') return;
  if (role === 'teacher') {
    const sections = await teacherSectionsForCourse(userId, courseId);
    if (!sections.includes(sectionId)) throw new HttpError(403, 'This is not your assigned class');
    return;
  }
  throw new HttpError(403, 'Only the assigned teacher can record attendance');
}

attendanceRouter.get(
  '/sessions',
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id);
    if (!courseId) throw new HttpError(400, 'course_id is required');
    const rows = await db.all(
      `SELECT cs.*, c.code, c.title, s.name AS section_name,
              (SELECT COUNT(a.id) FROM attendance a WHERE a.session_id = cs.id) AS marked
         FROM class_sessions cs
         JOIN courses c ON c.id = cs.course_id
         JOIN sections s ON s.id = cs.section_id
        WHERE cs.course_id = ?
        ORDER BY cs.session_date DESC, cs.start_time`,
      [courseId],
    );
    res.json({ sessions: rows });
  }),
);

attendanceRouter.post(
  '/sessions',
  requireRole('teacher', 'admin'),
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
    if (req.user!.role === 'teacher') {
      await assertCanMark(req.user!.id, body.section_id, body.course_id, req.user!.role);
    }
    try {
      const id = await db.insert(
        `INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, topic)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [body.course_id, body.section_id, req.user!.id, body.session_date, body.start_time, body.topic],
      );
      audit(req.user!.id, 'create', 'class_session', id, body.session_date);
      res.status(201).json({ id });
    } catch {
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
    if (req.user!.role === 'teacher') {
      await assertCanMark(req.user!.id, session.section_id, session.course_id, req.user!.role);
    } else if (!(await canManageCourse(req.user!, session.course_id))) {
      throw new HttpError(403, 'You cannot view this session');
    }
    const rows = await db.all(
      `SELECT u.id AS student_id, u.full_name, u.institutional_id, a.status, a.marked_at
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
         LEFT JOIN attendance a ON a.session_id = ? AND a.student_id = u.id
        WHERE e.course_id = ? AND e.section_id = ? AND e.status = 'active'
        ORDER BY u.full_name`,
      [id, session.course_id, session.section_id],
    );
    res.json({ session, roster: rows });
  }),
);

attendanceRouter.put(
  '/sessions/:id',
  requireRole('teacher', 'admin'),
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
    if (req.user!.role === 'teacher') {
      await assertCanMark(req.user!.id, session.section_id, session.course_id, req.user!.role);
    }

    const records = body.records ?? [];
    if (records.length) {
      const enrolled = await db.all<{ student_id: number }>(
        `SELECT student_id FROM enrollments
          WHERE course_id = ? AND section_id = ? AND status = 'active'`,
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
        await tx.exec(
          'UPDATE class_sessions SET topic = COALESCE(?, topic), status = COALESCE(?, status) WHERE id = ?',
          [body.topic ?? null, body.status ?? null, id],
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
        await tx.exec("UPDATE class_sessions SET status = 'completed' WHERE id = ?", [id]);
      }
    });
    audit(req.user!.id, 'attendance_save', 'class_session', id, `${records.length} records`);
    res.json({ ok: true, saved: records.length });
  }),
);

/** Student's own attendance summary across all enrolled courses. */
attendanceRouter.get(
  '/attendance/me',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const courses = await db.all<Record<string, number | string>>(
      `SELECT c.id, c.code, c.title,
              COUNT(a.id) AS eligible,
              SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END) AS present,
              SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END) AS late,
              SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END) AS absent,
              SUM(CASE WHEN a.status = 'excused' THEN 1 ELSE 0 END) AS excused
         FROM enrollments e
         JOIN courses c ON c.id = e.course_id
         LEFT JOIN attendance a ON a.student_id = e.student_id
         LEFT JOIN class_sessions cs ON cs.id = a.session_id AND cs.course_id = c.id AND cs.status = 'completed'
        WHERE e.student_id = ? AND e.status = 'active' AND (a.id IS NULL OR cs.id IS NOT NULL)
        GROUP BY c.id ORDER BY c.code`,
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

attendanceRouter.get(
  '/attendance/class-history',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id);
    if (!courseId) throw new HttpError(400, 'course_id is required');
    if (!(await canManageCourse(req.user!, courseId))) throw new HttpError(403, 'You cannot view this course');
    const rows = await db.all(
      `SELECT cs.id, cs.session_date, cs.start_time, cs.topic, cs.status, s.name AS section_name,
              SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END) AS present,
              SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END) AS absent,
              SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END) AS late,
              COUNT(a.id) AS marked
         FROM class_sessions cs
         JOIN sections s ON s.id = cs.section_id
         LEFT JOIN attendance a ON a.session_id = cs.id
        WHERE cs.course_id = ?
        GROUP BY cs.id ORDER BY cs.session_date DESC`,
      [courseId],
    );
    res.json({ history: rows });
  }),
);
