import { Router } from 'express';
import { z } from 'zod';
import { db, transaction } from '../db.js';
import { copyDraft } from '../services/practice.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import type { SessionUser } from '../auth.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { withAi } from '../services/aiLimit.js';
import { audit } from '../services/audit.js';
import { canAccessCourse, canManageCourse, canReadResource, readableResourceFilter, scopeFor } from '../services/access.js';
import {
  aiHealth,
  askTutor,
  draftQuestions,
  insights,
  summarize,
  type Summary,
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
      throw new HttpError(403, 'You can only ask about your own enrolled subjects');
    }
    const course = await db.one<{ code: string; title: string }>('SELECT code, title FROM courses WHERE id = ?', [
      body.course_id,
    ]);
    if (!course) throw new HttpError(404, 'Subject not found');
    const documentIds = await permittedDocuments(req.user!, body.course_id);
    if (!documentIds.length) {
      res.json({
        answer:
          'This subject has no indexed study material yet. Ask your teacher to upload and index a resource, then try again.',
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
    const result = await withAi(req.user!.id, () => askTutor({
      question: body.question,
      course_id: body.course_id,
      course_title: `${course.code} — ${course.title}`,
      allowed_document_ids: documentIds,
      previous: previous ?? null,
    }));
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
      kind: string;
      summary_json: Summary | null;
    }>('SELECT * FROM resources WHERE id = ?', [body.resource_id]);
    if (!row) throw new HttpError(404, 'Resource not found');
    if (!(await canReadResource(req.user!, row))) throw new HttpError(403, 'You cannot open this material');
    if (row.kind === 'past_paper') throw new HttpError(400, 'A question paper has no summary');
    if (!row.text_content) throw new HttpError(400, 'This resource has no text to summarize');
    if (row.summary_json) {
      res.json(row.summary_json);
      return;
    }
    const text = row.text_content.slice(0, 60_000);
    const result = await withAi(req.user!.id, () => summarize({
      text,
      allowed_document_ids: [`resource-${row.id}`],
      document_id: `resource-${row.id}`,
    }));
    // Quotes are only the stand-in while the model is not running.
    if (result.provider !== 'quotes') await db.exec('UPDATE resources SET summary_json = ? WHERE id = ?', [JSON.stringify(result), row.id]);
    res.json(result);
  }),
);

aiRouter.post(
  '/quiz',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z
        .object({
          resource_id: z.coerce.number().int().positive().optional(),
          concept_id: z.coerce.number().int().positive().optional(),
          count: z.coerce.number().int().min(1).max(8).default(5),
          title: z.string().max(200).optional(),
        })
        .refine((value) => Boolean(value.resource_id) !== Boolean(value.concept_id), { message: 'Choose one material or one concept' }),
      req.body,
    );
    const target = body.resource_id
      ? await db.one<{ course_id: number; name: string }>('SELECT course_id, title AS name FROM resources WHERE id = ?', [body.resource_id])
      : await db.one<{ course_id: number; name: string }>('SELECT course_id, name FROM concepts WHERE id = ?', [body.concept_id]);
    if (!target) throw new HttpError(404, body.resource_id ? 'Material not found' : 'Concept not found');
    if (!(await canManageCourse(req.user!, target.course_id))) throw new HttpError(403, 'Not your subject');
    // Students of every section will see these questions, so a concept draws only on notes that all of them may read.
    const documents = await db.all<{ id: number }>(
      `SELECT id FROM resources WHERE course_id = ? AND status = 'indexed'
          AND ${body.resource_id ? 'id = ?' : "?::int IS NOT NULL AND audience <> 'faculty' AND section_id IS NULL"}`,
      [target.course_id, body.resource_id ?? body.concept_id],
    );
    if (!documents.length) throw new HttpError(409, body.resource_id ? 'This material is not prepared for the AI yet' : 'This subject has no readable notes for all sections yet');
    const known = await db.all<{ prompt: string }>('SELECT prompt FROM practice_questions WHERE course_id = ? ORDER BY id DESC LIMIT 300', [target.course_id]);
    const drafted = await db.all<{ prompt: string }>(
      `SELECT item->>'question' AS prompt FROM ai_quizzes q, jsonb_array_elements(q.questions_json::jsonb) item WHERE q.course_id = ? AND q.status <> 'approved' LIMIT 200`,
      [target.course_id],
    );
    const result = await withAi(req.user!.id, () => draftQuestions({
      course_id: target.course_id,
      allowed_document_ids: documents.map((row) => `resource-${row.id}`),
      topic: body.concept_id ? target.name : null,
      count: body.count,
      known: [...drafted, ...known].map((row) => row.prompt).filter(Boolean).slice(0, 300),
    }));
    if (!result.covered) throw new HttpError(409, `Your notes do not cover "${target.name}" yet. Add a note about it first.`);
    const { questions } = result;
    if (!questions.length) throw new HttpError(409, 'No new question passed the checks. There may already be a question for every fact in these notes.');
    const sources = [...new Set(questions.map((question) => question.document_id).filter(Boolean))];
    const resourceId = body.resource_id ?? (sources.length === 1 ? Number(sources[0]!.replace('resource-', '')) : null);
    const id = await db.insert(
      `INSERT INTO ai_quizzes (course_id, resource_id, concept_id, created_by, title, questions_json, status, provider)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)`,
      [target.course_id, resourceId, body.concept_id ?? null, req.user!.id, body.title ?? target.name, JSON.stringify(questions), result.provider],
    );
    audit(req.user!.id, 'draft', 'questions', id, `${questions.length} on ${target.name}, ${result.dropped} did not pass`);
    res.status(201).json({ id, questions, provider: result.provider, dropped: result.dropped });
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
      `SELECT q.*, c.code, c.title AS course_title, u.full_name AS created_by_name, k.name AS concept_name, r.title AS resource_title
         FROM ai_quizzes q JOIN courses c ON c.id = q.course_id JOIN users u ON u.id = q.created_by
         LEFT JOIN concepts k ON k.id = q.concept_id LEFT JOIN resources r ON r.id = q.resource_id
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
    if (!(await canManageCourse(req.user!, row.course_id))) throw new HttpError(403, 'Not your subject');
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

const decided = z.object({
  keep: z.boolean(),
  question: z.string().trim().min(5).max(500),
  options: z.array(z.string().trim().min(1).max(200)).min(2).max(6),
  answer: z.string().trim().min(1).max(200),
  explanation: z.string().trim().max(600).default(''),
});

/** The teacher has looked at every question: some stay, perhaps corrected, and the others are left out. */
aiRouter.post(
  '/quizzes/:id/decide',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const { questions } = parse(z.object({ questions: z.array(decided).min(1).max(20) }), req.body);
    for (const item of questions.filter((question) => question.keep)) {
      if (new Set(item.options.map((option) => option.toLowerCase())).size !== item.options.length) throw new HttpError(400, `Two options are the same: ${item.question}`);
      if (!item.options.includes(item.answer)) throw new HttpError(400, `Choose the right option: ${item.question}`);
    }
    const row = await db.one<{ course_id: number }>('SELECT course_id FROM ai_quizzes WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Question draft not found');
    if (!(await canManageCourse(req.user!, row.course_id))) throw new HttpError(403, 'Not your subject');
    const kept = questions.filter((question) => question.keep).length;
    await transaction(async (tx) => {
      const draft = (await tx.one<{ status: string; questions_json: string }>('SELECT status, questions_json FROM ai_quizzes WHERE id = ? FOR UPDATE', [id]))!;
      if (draft.status !== 'draft') throw new HttpError(409, 'Somebody has decided about these questions already. Reload the page.');
      const before = JSON.parse(draft.questions_json) as Array<Record<string, unknown>>;
      if (before.length !== questions.length) throw new HttpError(409, 'The draft changed. Reload the page.');
      const after = before.map((old, index) => {
        const { keep, ...text } = questions[index];
        const edited = keep && (old.question !== text.question || old.answer !== text.answer || JSON.stringify(old.options) !== JSON.stringify(text.options));
        return keep ? { ...old, ...text, ...(edited ? { edited: true } : {}) } : { ...old, rejected: true };
      });
      await tx.exec('UPDATE ai_quizzes SET questions_json = ?, status = ?, reviewed_by = ?, reviewed_at = now() WHERE id = ?', [JSON.stringify(after), kept ? 'approved' : 'rejected', req.user!.id, id]);
      if (kept) await copyDraft(tx, id);
    });
    audit(req.user!.id, 'approve', 'questions', id, `${kept} of ${questions.length} kept`);
    res.json({ ok: true, kept });
  }),
);

aiRouter.post(
  '/insights',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ course_id: z.coerce.number().int().positive() }), req.body);
    if (!(await canManageCourse(req.user!, body.course_id))) throw new HttpError(403, 'Not your subject');
    const course = await db.one<{ code: string; title: string }>('SELECT code, title FROM courses WHERE id = ?', [
      body.course_id,
    ]);
    if (!course) throw new HttpError(404, 'Subject not found');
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
