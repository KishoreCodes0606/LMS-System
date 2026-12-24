import { Router } from 'express';
import { z } from 'zod';
import { db, isDuplicate, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { canManageClass, openSection } from '../services/access.js';
import { audit } from '../services/audit.js';
import { notifyUsers } from '../services/notify.js';

export const correctionsRouter = Router();
correctionsRouter.use('/corrections', authenticate);

type Kind = 'attendance' | 'exam' | 'assignment' | 'quiz';
const STATUSES = ['present', 'absent', 'late', 'excused'];

/** One record as it stands now: whose it is, which class it belongs to, and whether the student may see it. */
const RECORD: Record<Kind, string> = {
  attendance: `SELECT a.id, a.student_id, cs.course_id, cs.section_id, a.status AS value, NULL::float AS max_marks, TRUE AS shown,
                      'Attendance on ' || to_char(cs.session_date::date, 'FMDD Mon YYYY') AS label
                 FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id`,
  exam: `SELECT a.id, a.student_id, x.course_id, x.section_id, a.marks::text AS value, x.max_marks::float AS max_marks,
                (x.results_published AND a.marks IS NOT NULL) AS shown, initcap(replace(x.exam_type, '_', ' ')) || ' marks' AS label
           FROM exam_results a JOIN exams x ON x.id = a.exam_id`,
  assignment: `SELECT a.id, a.student_id, x.course_id, x.section_id, a.marks::text AS value, x.max_marks::float AS max_marks,
                      (a.status = 'reviewed') AS shown, x.title AS label
                 FROM submissions a JOIN assignments x ON x.id = a.assignment_id`,
  quiz: `SELECT a.id, a.student_id, x.course_id, x.section_id, a.score::float::text AS value, a.max_marks::float AS max_marks,
                (a.status = 'evaluated' AND (x.results_released OR x.result_visibility = 'immediate')) AS shown, x.title AS label
           FROM quiz_attempts a JOIN quizzes x ON x.id = a.quiz_id`,
};

interface RecordNow {
  id: number;
  student_id: number;
  course_id: number;
  section_id: number;
  value: string | null;
  max_marks: number | null;
  shown: boolean;
  label: string;
}

const LINK: Record<Kind, string> = { attendance: '/attendance', exam: '/results', assignment: '/corrections', quiz: '/quiz' };

correctionsRouter.get(
  '/corrections',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const mine = user.role === 'student';
    // Staff see the requests they may answer: those of the classes they teach. Administrators see all.
    const reach =
      user.role === 'admin'
        ? 'TRUE'
        : mine
          ? 'q.student_id = ?'
          : 'EXISTS (SELECT 1 FROM faculty_courses f WHERE f.teacher_id = ? AND f.course_id = q.course_id AND f.section_id = q.section_id)';
    const rows = await db.all<Record<string, unknown> & { kind: Kind; record_id: number; status: string }>(
      `SELECT q.id, q.kind, q.record_id, q.label, q.message, q.value_before, q.value_after, q.status, q.reply, q.created_at, q.decided_at,
              c.code, c.title AS course_title, s.name AS section_name, u.full_name AS student_name, u.institutional_id,
              d.full_name AS decided_by_name
         FROM correction_requests q JOIN courses c ON c.id = q.course_id JOIN sections s ON s.id = q.section_id
         JOIN users u ON u.id = q.student_id LEFT JOIN users d ON d.id = q.decided_by
        WHERE ${reach}
        ORDER BY (q.status = 'open') DESC, COALESCE(q.decided_at, q.created_at) DESC LIMIT 200`,
      user.role === 'admin' ? [] : [user.id],
    );
    for (const kind of Object.keys(RECORD) as Kind[]) {
      const open = rows.filter((row) => row.kind === kind && row.status === 'open');
      if (!open.length) continue;
      const now = await db.all<RecordNow>(`${RECORD[kind]} WHERE a.id = ANY(?::int[])`, [open.map((row) => row.record_id)]);
      for (const row of open) {
        const record = now.find((item) => item.id === row.record_id);
        row.value_now = record?.value ?? null;
        row.max_marks = record?.max_marks ?? null;
      }
    }
    res.json({ requests: rows });
  }),
);

correctionsRouter.post(
  '/corrections',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        kind: z.enum(['attendance', 'exam', 'assignment', 'quiz']),
        // The examination for an exam and the assignment for its work: that is what the student's pages know.
        of: z.coerce.number().int().positive(),
        message: z.string().trim().min(10, 'Say in a few words what is wrong').max(1000),
      }),
      req.body,
    );
    const key = { attendance: 'a.id', exam: 'a.exam_id', assignment: 'a.assignment_id', quiz: 'a.id' }[body.kind];
    const record = await db.one<RecordNow>(`${RECORD[body.kind]} WHERE ${key} = ? AND a.student_id = ?`, [body.of, req.user!.id]);
    if (!record?.shown) throw new HttpError(404, 'There is no published record to correct');
    const running = await db.one(`SELECT 1 AS ok FROM sections s WHERE s.id = ? AND ${openSection('s')}`, [record.section_id]);
    if (!running) throw new HttpError(409, 'This semester is finished. Ask the administrator to reopen it.');
    let id: number;
    try {
      id = await db.insert(
        `INSERT INTO correction_requests (student_id, kind, record_id, course_id, section_id, label, value_before, message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.user!.id, body.kind, record.id, record.course_id, record.section_id, record.label, record.value, body.message],
      );
    } catch (err) {
      if (isDuplicate(err)) throw new HttpError(409, 'You already asked about this. It is waiting for an answer.');
      throw err;
    }
    const teachers = await db.all<{ id: number }>(
      `SELECT u.id FROM faculty_courses f JOIN users u ON u.id = f.teacher_id AND u.status = 'active'
        WHERE f.course_id = ? AND f.section_id = ?`,
      [record.course_id, record.section_id],
    );
    await notifyUsers(
      teachers.map((row) => row.id),
      { type: 'correction_new', title: `${req.user!.full_name} asks for a correction`, body: record.label, link: '/corrections', courseId: record.course_id, dedupeKey: `correction-${id}` },
    );
    audit(req.user!.id, 'correction_ask', 'correction', id, record.label);
    res.status(201).json({ id });
  }),
);

correctionsRouter.delete(
  '/corrections/:id',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const gone = await db.exec("DELETE FROM correction_requests WHERE id = ? AND student_id = ? AND status = 'open'", [intParam(req.params.id), req.user!.id]);
    if (!gone) throw new HttpError(404, 'This request was answered already');
    res.json({ ok: true });
  }),
);

correctionsRouter.post(
  '/corrections/:id/decide',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({ accept: z.boolean(), value: z.union([z.string(), z.number()]).optional(), reply: z.string().trim().max(1000).optional().default('') }),
      req.body,
    );
    if (!body.accept && body.reply.length < 3) throw new HttpError(400, 'Tell the student why the record stays as it is');
    const done = await transaction(async (tx) => {
      const ask = await tx.one<{ student_id: number; kind: Kind; record_id: number; course_id: number; section_id: number; status: string; label: string; value_before: string | null }>(
        'SELECT * FROM correction_requests WHERE id = ? FOR UPDATE',
        [id],
      );
      if (!ask) throw new HttpError(404, 'Request not found');
      if (!(await canManageClass(req.user!, ask.course_id, ask.section_id))) throw new HttpError(403, 'Not your class');
      if (ask.status !== 'open') throw new HttpError(409, 'This request was answered already');
      let after: string | null = null;
      if (body.accept) {
        const record = await tx.one<RecordNow>(`${RECORD[ask.kind]} WHERE a.id = ?`, [ask.record_id]);
        if (!record) throw new HttpError(409, 'The record is no longer there');
        if (ask.kind === 'attendance') {
          after = String(body.value ?? '');
          if (!STATUSES.includes(after)) throw new HttpError(400, 'Choose the correct attendance');
          if (after === record.value) throw new HttpError(400, 'That is what the record says already');
          await tx.exec("UPDATE attendance SET status = ?, marked_by = ?, marked_at = now(), verification_method = 'manual' WHERE id = ?", [after, req.user!.id, record.id]);
        } else if (ask.kind === 'quiz') {
          // A quiz score is the sum of its answers, so it is corrected where the answers are marked.
          if (record.value === ask.value_before) throw new HttpError(400, 'Correct the answers of this quiz first, then accept');
          after = record.value;
        } else {
          const marks = body.value === undefined || body.value === '' ? NaN : Number(body.value);
          if (!Number.isFinite(marks) || marks < 0 || marks > Number(record.max_marks)) throw new HttpError(400, `Enter marks from 0 to ${record.max_marks}`);
          if (marks === Number(record.value)) throw new HttpError(400, 'That is what the record says already');
          after = String(marks);
          await tx.exec(
            ask.kind === 'exam'
              ? 'UPDATE exam_results SET marks = ?, graded_by = ?, graded_at = now(), updated_at = now() WHERE id = ?'
              : 'UPDATE submissions SET marks = ?, graded_by = ?, graded_at = now() WHERE id = ?',
            [marks, req.user!.id, record.id],
          );
        }
      }
      await tx.exec('UPDATE correction_requests SET status = ?, value_after = ?, reply = ?, decided_by = ?, decided_at = now() WHERE id = ?', [
        body.accept ? 'accepted' : 'declined',
        after,
        body.reply || null,
        req.user!.id,
        id,
      ]);
      return { ...ask, after };
    });
    audit(req.user!.id, body.accept ? 'correction_accept' : 'correction_decline', 'correction', id, `${done.label}: ${done.value_before ?? 'none'}${body.accept ? ` to ${done.after}` : ' kept'}`);
    await notifyUsers([done.student_id], {
      type: 'correction_answer',
      title: body.accept ? `Corrected: ${done.label}` : `Not changed: ${done.label}`,
      body: [body.accept ? `It is now ${done.after}.` : '', body.reply].filter(Boolean).join(' ') || null,
      link: body.accept ? LINK[done.kind] : '/corrections',
      courseId: done.course_id,
      dedupeKey: `correction-answer-${id}`,
    });
    res.json({ ok: true });
  }),
);
