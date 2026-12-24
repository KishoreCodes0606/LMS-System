import { Router } from 'express';
import { z } from 'zod';
import { db, transaction } from '../db.js';
import { copyDraft } from '../services/practice.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import type { SessionUser } from '../auth.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { canAccessCourse, canManageCourse, canReadResource, readableResourceFilter, scopeFor } from '../services/access.js';
import {
  aiHealth,
  askTutor,
  generateQuiz,
  insights,
  summarize,
  type QuizQuestion,
} from '../services/aiClient.js';

export const aiRouter = Router();
aiRouter.use(authenticate);

/** Indexed documents of one course that the tutor may quote to this user. */
export async function permittedDocuments(user: SessionUser, courseId: number): Promise<string[]> {
  const readable = readableResourceFilter(user, 'r');
  const rows = await db.all<{ id: number }>(
    `SELECT r.id FROM resources r WHERE r.course_id = ? AND r.status = 'indexed' AND ${readable.sql}`,
    [courseId, ...readable.params],
  );
  return rows.map((r) => `resource-${r.id}`);
}

aiRouter.get(
  '/status',
  asyncHandler(async (_req, res) => {
    const health = await aiHealth();
    res.json({ available: Boolean(health), ...(health ?? {}) });
  }),
);

aiRouter.post(
  '/tutor',
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        course_id: z.coerce.number().int().positive(),
        question: z.string().min(3).max(1000),
      }),
      req.body,
    );
    if (!(await canAccessCourse(req.user!, body.course_id))) {
      throw new HttpError(403, 'You can only ask about your own enrolled courses');
    }
    const course = await db.one<{ code: string; title: string }>('SELECT code, title FROM courses WHERE id = ?', [
      body.course_id,
    ]);
    if (!course) throw new HttpError(404, 'Course not found');
    const documentIds = await permittedDocuments(req.user!, body.course_id);
    if (!documentIds.length) {
      res.json({
        answer:
          'This course has no indexed study material yet. Ask your teacher to upload and index a resource, then try again.',
        sources: [],
        grounded: false,
        provider: 'none',
        latency_ms: 0,
      });
      return;
    }
    // "Why is that?" makes sense only next to the question before it.
    const previous = await db.one<{ question: string; answer: string }>(
      `SELECT question, left(answer, 6000) AS answer FROM ai_interactions
        WHERE user_id = ? AND course_id = ? AND mode = 'tutor' AND grounded AND created_at > now() - interval '30 minutes'
        ORDER BY id DESC LIMIT 1`,
      [req.user!.id, body.course_id],
    );
    const result = await askTutor({
      question: body.question,
      course_id: body.course_id,
      course_title: `${course.code} — ${course.title}`,
      allowed_document_ids: documentIds,
      previous: previous ?? null,
    });
    await db.exec(
      `INSERT INTO ai_interactions (user_id, course_id, mode, question, answer, sources_json, latency_ms, grounded, provider)
       VALUES (?, ?, 'tutor', ?, ?, ?, ?, ?, ?)`,
      [
        req.user!.id,
        body.course_id,
        body.question,
        result.answer,
        JSON.stringify(result.sources ?? []),
        result.latency_ms ?? 0,
        Boolean(result.grounded),
        result.provider,
      ],
    );
    res.json(result);
  }),
);

aiRouter.get(
  '/tutor/history',
  asyncHandler(async (req, res) => {
    const rows = await db.all(
      `SELECT id, course_id, question, answer, sources_json, provider, created_at
         FROM ai_interactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`,
      [req.user!.id],
    );
    res.json({ history: rows });
  }),
);

aiRouter.post(
  '/summarize',
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ resource_id: z.coerce.number().int().positive(), length: z.enum(['short', 'detailed']).optional() }),
      req.body,
    );
    const row = await db.one<{
      id: number;
      course_id: number;
      title: string;
      text_content: string | null;
      section_id: number | null;
      audience: string;
    }>('SELECT * FROM resources WHERE id = ?', [body.resource_id]);
    if (!row) throw new HttpError(404, 'Resource not found');
    if (!(await canReadResource(req.user!, row))) throw new HttpError(403, 'You cannot open this material');
    if (!row.text_content) throw new HttpError(400, 'This resource has no text to summarize');
    const result = await summarize({
      text: row.text_content.slice(0, 12_000),
      allowed_document_ids: [`resource-${row.id}`],
      document_id: `resource-${row.id}`,
    });
    res.json(result);
  }),
);

aiRouter.post(
  '/quiz',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        resource_id: z.coerce.number().int().positive(),
        count: z.coerce.number().int().min(3).max(10).default(5),
        title: z.string().max(200).optional(),
      }),
      req.body,
    );
    const row = await db.one<{ id: number; course_id: number; title: string; text_content: string | null }>(
      'SELECT * FROM resources WHERE id = ?',
      [body.resource_id],
    );
    if (!row) throw new HttpError(404, 'Resource not found');
    if (!(await canManageCourse(req.user!, row.course_id))) throw new HttpError(403, 'Not your course');
    if (!row.text_content) throw new HttpError(400, 'This resource has no text to generate questions from');
    const result = await generateQuiz({
      text: row.text_content.slice(0, 12_000),
      document_id: `resource-${row.id}`,
      allowed_document_ids: [`resource-${row.id}`],
      count: body.count,
    });
    const questions: QuizQuestion[] = result.questions ?? [];
    if (!questions.length) throw new HttpError(502, 'The AI service returned no questions');
    const id = await db.insert(
      `INSERT INTO ai_quizzes (course_id, resource_id, created_by, title, questions_json, status)
       VALUES (?, ?, ?, ?, ?, 'draft')`,
      [
        row.course_id,
        row.id,
        req.user!.id,
        body.title ?? `Draft quiz — ${row.title}`,
        JSON.stringify(questions),
      ],
    );
    res.status(201).json({ id, questions, provider: result.provider });
  }),
);

aiRouter.get(
  '/quizzes',
  // Drafts contain the answers, so students must not read them.
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id) || null;
    if (courseId && !(await canAccessCourse(req.user!, courseId))) throw new HttpError(403, 'Not allowed');
    const scope = await scopeFor(req.user!);
    const rows = await db.all(
      `SELECT q.*, c.code, c.title AS course_title, u.full_name AS created_by_name
         FROM ai_quizzes q JOIN courses c ON c.id = q.course_id JOIN users u ON u.id = q.created_by
        WHERE (?::int IS NULL OR q.course_id = ?::int)
          AND (?::boolean OR q.course_id = ANY(?::int[]))
        ORDER BY q.created_at DESC`,
      [courseId, courseId, scope.all, scope.courseIds],
    );
    res.json({ quizzes: rows });
  }),
);

aiRouter.post(
  '/quizzes/:id/review',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(z.object({ status: z.enum(['approved', 'rejected']) }), req.body);
    const row = await db.one<{ course_id: number }>('SELECT course_id FROM ai_quizzes WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Quiz draft not found');
    if (!(await canManageCourse(req.user!, row.course_id))) throw new HttpError(403, 'Not your course');
    await transaction(async (tx) => {
      await tx.exec('UPDATE ai_quizzes SET status = ?, reviewed_by = ?, reviewed_at = now() WHERE id = ?', [
        body.status,
        req.user!.id,
        id,
      ]);
      if (body.status === 'approved') await copyDraft(tx, id);
    });
    res.json({ ok: true });
  }),
);

aiRouter.post(
  '/insights',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ course_id: z.coerce.number().int().positive() }), req.body);
    if (!(await canManageCourse(req.user!, body.course_id))) throw new HttpError(403, 'Not your course');
    const course = await db.one<{ code: string; title: string }>('SELECT code, title FROM courses WHERE id = ?', [
      body.course_id,
    ]);
    if (!course) throw new HttpError(404, 'Course not found');
    const stats = await db.all<{ status: string; n: number }>(
      `SELECT a.status, COUNT(*) AS n FROM attendance a
         JOIN class_sessions cs ON cs.id = a.session_id
         JOIN sections s ON s.id = cs.section_id AND s.closed_at IS NULL
        WHERE cs.course_id = ? AND cs.status = 'completed' GROUP BY a.status`,
      [body.course_id],
    );
    const breakdown = Object.fromEntries(stats.map((s) => [s.status, s.n]));
    const total = Object.values(breakdown).reduce((sum: number, n) => sum + Number(n), 0);
    const attendanceRate = total ? ((Number(breakdown.present ?? 0) + Number(breakdown.late ?? 0)) / total) * 100 : 0;
    const assignmentStats = await db.one<{
      total: number;
      submitted: number;
      graded: number;
      average: number | null;
    }>(
      `SELECT COUNT(a.id) AS total,
              (SELECT COUNT(*) FROM submissions s JOIN assignments a2 ON a2.id = s.assignment_id JOIN sections k ON k.id = a2.section_id AND k.closed_at IS NULL WHERE a2.course_id = ?) AS submitted,
              (SELECT COUNT(*) FROM submissions s JOIN assignments a2 ON a2.id = s.assignment_id JOIN sections k ON k.id = a2.section_id AND k.closed_at IS NULL WHERE a2.course_id = ? AND s.status = 'reviewed') AS graded,
              (SELECT AVG(s.marks) FROM submissions s JOIN assignments a2 ON a2.id = s.assignment_id JOIN sections k ON k.id = a2.section_id AND k.closed_at IS NULL WHERE a2.course_id = ? AND s.marks IS NOT NULL) AS average
         FROM assignments a JOIN sections k ON k.id = a.section_id AND k.closed_at IS NULL WHERE a.course_id = ?`,
      [body.course_id, body.course_id, body.course_id, body.course_id],
    );
    const result = await insights({
      course_title: `${course.code} — ${course.title}`,
      attendance_rate: Math.round(attendanceRate * 10) / 10,
      attendance_breakdown: breakdown,
      assignment_stats: {
        total: assignmentStats?.total ?? 0,
        submitted: assignmentStats?.submitted ?? 0,
        graded: assignmentStats?.graded ?? 0,
        average_marks:
          assignmentStats?.average === null || assignmentStats?.average === undefined
            ? null
            : Math.round(assignmentStats.average * 10) / 10,
      },
    });
    res.json({
      ...result,
      attendance_rate: Math.round(attendanceRate * 10) / 10,
      attendance_breakdown: breakdown,
      assignment_stats: assignmentStats,
    });
  }),
);
