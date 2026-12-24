import { Router } from 'express';
import { z } from 'zod';
import { db, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { TODAY } from '../services/practice.js';

/** Study time belongs to the student. Every route here is for the signed-in student only. */
export const focusRouter = Router();
focusRouter.use('/focus', authenticate, requireRole('student'));

const FIELDS = 'id, course_id, assignment_id, task_title, planned_minutes, active_seconds, started_at, ended_at';

focusRouter.post(
  '/focus',
  asyncHandler(async (req, res) => {
    const student = req.user!.id;
    const body = parse(
      z.object({
        assignment_id: z.number().int().positive().nullable().optional(),
        course_id: z.number().int().positive().nullable().optional(),
        planned_minutes: z.number().int().min(5).max(120).nullable().optional(),
      }),
      req.body,
    );
    const task = body.assignment_id
      ? await db.one<{ course_id: number; title: string }>(
          `SELECT a.course_id, a.title FROM assignments a
             JOIN enrollments en ON en.course_id = a.course_id AND en.section_id = a.section_id AND en.student_id = ? AND en.status = 'active'
            WHERE a.id = ?`,
          [student, body.assignment_id],
        )
      : await db.one<{ course_id: number; title: string }>(
          `SELECT c.id AS course_id, c.title FROM courses c
             JOIN enrollments en ON en.course_id = c.id AND en.student_id = ? AND en.status = 'active' WHERE c.id = ?`,
          [student, body.course_id ?? 0],
        );
    if (!task) throw new HttpError(404, 'This task is not in your subjects');
    const session = await transaction(async (tx) => {
      await tx.exec('UPDATE focus_sessions SET ended_at = last_seen_at WHERE student_id = ? AND ended_at IS NULL', [student]);
      return tx.one(
        `INSERT INTO focus_sessions (student_id, course_id, assignment_id, task_title, planned_minutes)
         VALUES (?, ?, ?, ?, ?) RETURNING ${FIELDS}`,
        [student, task.course_id, body.assignment_id ?? null, task.title, body.planned_minutes ?? null],
      );
    });
    res.status(201).json({ session });
  }),
);

focusRouter.patch(
  '/focus/:id',
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ active_seconds: z.number().int().min(0).max(14400), end: z.boolean().optional() }), req.body);
    // Time can only grow, and never past the time that has really gone by.
    const session = await db.one(
      `UPDATE focus_sessions
          SET active_seconds = LEAST(14400, EXTRACT(EPOCH FROM now() - started_at)::int, GREATEST(active_seconds, ?::int)),
              last_seen_at = now(), ended_at = CASE WHEN ?::boolean THEN now() ELSE NULL END
        WHERE id = ? AND student_id = ? AND ended_at IS NULL RETURNING ${FIELDS}`,
      [body.active_seconds, body.end ?? false, intParam(req.params.id), req.user!.id],
    );
    if (!session) throw new HttpError(404, 'This session has ended');
    res.json({ session });
  }),
);

focusRouter.get(
  '/focus/summary',
  asyncHandler(async (req, res) => {
    const student = req.user!.id;
    const days = await db.all<{ date: string; seconds: number }>(
      `SELECT d::date::text AS date, COALESCE((
                SELECT SUM(f.active_seconds) FROM focus_sessions f
                 WHERE f.student_id = ? AND (f.started_at AT TIME ZONE 'Asia/Kolkata')::date = d::date), 0) AS seconds
         FROM generate_series(${TODAY} - 6, ${TODAY}, interval '1 day') d ORDER BY d`,
      [student],
    );
    const running = await db.one(`SELECT ${FIELDS} FROM focus_sessions WHERE student_id = ? AND ended_at IS NULL`, [student]);
    res.json({ days: days.map((day) => ({ ...day, seconds: Number(day.seconds) })), running: running ?? null });
  }),
);

focusRouter.delete(
  '/focus',
  asyncHandler(async (req, res) => {
    await db.exec('DELETE FROM focus_sessions WHERE student_id = ?', [req.user!.id]);
    res.json({ ok: true });
  }),
);
