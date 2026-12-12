import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { canAccessCourse, scopeFor } from '../services/access.js';

export const noticesRouter = Router();
noticesRouter.use(authenticate);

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
          OR a.course_id IN (${placeholders})
          OR (a.audience = 'faculty' AND ?::text IN ('teacher','hod','admin'))
          OR (a.audience = 'department' AND a.department_id = ?)
        )
        ORDER BY a.pinned DESC, a.published_at DESC
        LIMIT 100`,
      [...ids, req.user!.role, req.user!.department_id ?? -1],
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
      throw new HttpError(403, 'You cannot post to this course');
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
    res.status(201).json({ id });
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
    const scope = await scopeFor(req.user!);
    const base = `SELECT e.*, c.code, c.title AS course_title, s.name AS section_name
                    FROM exams e JOIN courses c ON c.id = e.course_id JOIN sections s ON s.id = e.section_id`;
    if (scope.all) {
      res.json({ exams: await db.all(`${base} ORDER BY e.exam_date, e.start_time`) });
      return;
    }
    const ids = scope.courseIds.length ? scope.courseIds : [-1];
    res.json({
      exams: await db.all(
        `${base} WHERE e.course_id IN (${ids.map(() => '?').join(',')})
          ORDER BY e.exam_date, e.start_time`,
        ids,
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
        room: z.string().max(40).optional().default(''),
      }),
      req.body,
    );
    if (!(await canAccessCourse(req.user!, body.course_id))) throw new HttpError(403, 'Not your course');
    const semester = await db.one<{ semester_id: number }>('SELECT semester_id FROM sections WHERE id = ?', [
      body.section_id,
    ]);
    if (!semester) throw new HttpError(400, 'Section does not exist');
    const id = await db.insert(
      `INSERT INTO exams (course_id, section_id, semester_id, exam_type, exam_date, start_time, duration_minutes, room, published_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        body.course_id,
        body.section_id,
        semester.semester_id,
        body.exam_type,
        body.exam_date,
        body.start_time,
        body.duration_minutes,
        body.room,
        req.user!.id,
      ],
    );
    audit(req.user!.id, 'publish', 'exam', id, body.exam_type);
    res.status(201).json({ id });
  }),
);

noticesRouter.delete(
  '/exams/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await db.one<{ course_id: number }>('SELECT course_id FROM exams WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Exam not found');
    if (!(await canAccessCourse(req.user!, row.course_id))) throw new HttpError(403, 'Not your course');
    await db.exec('DELETE FROM exams WHERE id = ?', [id]);
    res.json({ ok: true });
  }),
);
