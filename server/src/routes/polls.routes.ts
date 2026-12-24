import { Router } from 'express';
import { z } from 'zod';
import type { SessionUser } from '../auth.js';
import { db, transaction, type Queryable } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { canManageClass, canManageCourse, canReadClass } from '../services/access.js';
import { audit } from '../services/audit.js';
import { remember } from '../services/memory.js';
import { inOpenQuiz } from '../services/practice.js';

export const pollsRouter = Router();
pollsRouter.use('/polls', authenticate);

const staff = requireRole('teacher', 'hod', 'admin');
const KEYS = ['a', 'b', 'c', 'd', 'e', 'f'];

interface PollRow {
  id: number;
  course_id: number;
  section_id: number;
  practice_question_id: number | null;
  prompt: string;
  options: Array<{ key: string; text: string }>;
  correct_key: string | null;
  hide_bars: boolean;
  status: 'open' | 'closed';
  opened_at: string;
  closes_at: string;
  revealed_at: string | null;
  expired: boolean;
}

const POLL = `SELECT lp.*, lp.closes_at <= now() AS expired, c.code, c.title AS course_title, s.name AS section_name
                FROM live_polls lp JOIN courses c ON c.id = lp.course_id JOIN sections s ON s.id = lp.section_id`;

const classesWithQuestion = remember(['live_polls'], 2000, async (_: 'now') => {
  const rows = await db.all<{ key: string }>("SELECT DISTINCT course_id || '-' || section_id AS key FROM live_polls WHERE opened_at > now() - interval '60 minutes'");
  return new Set(rows.map((row) => row.key));
});
const classesOf = remember(['enrollments'], 60_000, async (studentId: number) =>
  (await db.all<{ key: string }>("SELECT course_id || '-' || section_id AS key FROM enrollments WHERE student_id = ? AND status = 'active'", [studentId])).map((row) => row.key),
);

async function loadPoll(user: SessionUser, id: number, change = true): Promise<PollRow> {
  const poll = await db.one<PollRow>(`${POLL} WHERE lp.id = ?`, [id]);
  if (!poll) throw new HttpError(404, 'Question not found');
  const allowed = change ? canManageClass : canReadClass;
  if (!(await allowed(user, poll.course_id, poll.section_id))) throw new HttpError(403, 'This is not your class');
  return poll;
}

const isFinal = (poll: PollRow): boolean => poll.revealed_at !== null || poll.expired;

/**
 * The poll as it may leave the server. Until it is final nobody receives the answer, not even
 * the teacher: that screen is on the projector.
 */
function view(poll: PollRow) {
  const { correct_key, expired, status, ...rest } = poll;
  const final = isFinal(poll);
  return { ...rest, status: expired ? 'closed' : status, final, has_answer: correct_key !== null, correct_key: final ? correct_key : undefined };
}

async function countsFor(pollId: number): Promise<Record<string, number>> {
  const rows = await db.all<{ option_key: string; n: number }>('SELECT option_key, COUNT(*) AS n FROM live_poll_answers WHERE poll_id = ? GROUP BY option_key', [pollId]);
  return Object.fromEntries(rows.map((row) => [row.option_key, Number(row.n)]));
}

/** One open question per class: opening a new one closes the last. */
async function open(
  tx: Queryable,
  poll: { course_id: number; section_id: number; teacher_id: number; practice_question_id: number | null; prompt: string; options: unknown; correct_key: string | null; hide_bars: boolean },
): Promise<number> {
  await tx.exec("UPDATE live_polls SET status = 'closed', closed_at = now() WHERE course_id = ? AND section_id = ? AND status = 'open'", [poll.course_id, poll.section_id]);
  return tx.insert(
    `INSERT INTO live_polls (course_id, section_id, teacher_id, practice_question_id, prompt, options, correct_key, hide_bars)
     VALUES (?, ?, ?, ?, ?, ?::jsonb, ?, ?)`,
    [poll.course_id, poll.section_id, poll.teacher_id, poll.practice_question_id, poll.prompt, JSON.stringify(poll.options), poll.correct_key, poll.hide_bars],
  );
}

/** Approved questions a teacher can ask. One that is in an open quiz is left out. */
pollsRouter.get(
  '/polls/questions',
  staff,
  asyncHandler(async (req, res) => {
    const courseId = intParam(String(req.query.course_id));
    if (!(await canManageCourse(req.user!, courseId))) throw new HttpError(403, 'Not your subject');
    const questions = await db.all(
      `SELECT pq.id, pq.prompt, pq.options, pq.section_id,
              (SELECT string_agg(k.name, ', ' ORDER BY k.name) FROM question_concepts qc JOIN concepts k ON k.id = qc.concept_id WHERE qc.question_id = pq.id) AS concept
         FROM practice_questions pq
         JOIN ai_quizzes aq ON aq.id = pq.ai_quiz_id AND aq.status = 'approved'
        WHERE pq.course_id = ? AND pq.type = 'mcq' AND NOT ${inOpenQuiz('pq')} ORDER BY pq.id`,
      [courseId],
    );
    res.json({ questions });
  }),
);

const newPoll = z.object({
  course_id: z.coerce.number().int().positive(),
  section_id: z.coerce.number().int().positive(),
  practice_question_id: z.number().int().positive().optional(),
  prompt: z.string().trim().min(3).max(500).optional(),
  options: z.array(z.string().trim().min(1).max(200)).min(2).max(6).optional(),
  correct_index: z.number().int().min(0).max(5).nullable().optional(),
  hide_bars: z.boolean().optional().default(false),
});

pollsRouter.post(
  '/polls',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(newPoll, req.body);
    if (!(await canManageClass(req.user!, body.course_id, body.section_id))) throw new HttpError(403, 'This is not your class');
    const taught = await db.one('SELECT 1 AS ok FROM faculty_courses WHERE course_id = ? AND section_id = ?', [body.course_id, body.section_id]);
    if (!taught) throw new HttpError(400, 'This section does not take the subject');

    let content: { practice_question_id: number | null; prompt: string; options: unknown; correct_key: string | null };
    if (body.practice_question_id) {
      const question = await db.one<{ prompt: string; options: unknown; correct_answers: string[] }>(
        `SELECT pq.prompt, pq.options, pq.correct_answers FROM practice_questions pq
           JOIN ai_quizzes aq ON aq.id = pq.ai_quiz_id AND aq.status = 'approved'
          WHERE pq.id = ? AND pq.course_id = ? AND (pq.section_id IS NULL OR pq.section_id = ?) AND pq.type = 'mcq'
            AND NOT ${inOpenQuiz('pq')}`,
        [body.practice_question_id, body.course_id, body.section_id],
      );
      if (!question) throw new HttpError(400, 'This question cannot be asked now');
      content = { practice_question_id: body.practice_question_id, prompt: question.prompt, options: question.options, correct_key: question.correct_answers[0] };
    } else {
      if (!body.prompt || !body.options) throw new HttpError(400, 'Write a question with at least two options');
      if (new Set(body.options).size !== body.options.length) throw new HttpError(400, 'Two options are the same');
      if (body.correct_index != null && body.correct_index >= body.options.length) throw new HttpError(400, 'The right answer is not one of the options');
      content = {
        practice_question_id: null,
        prompt: body.prompt,
        options: body.options.map((text, index) => ({ key: KEYS[index], text })),
        correct_key: body.correct_index == null ? null : KEYS[body.correct_index],
      };
    }
    const id = await transaction((tx) =>
      open(tx, { course_id: body.course_id, section_id: body.section_id, teacher_id: req.user!.id, hide_bars: body.hide_bars, ...content }),
    );
    audit(req.user!.id, 'open', 'class_question', id, content.prompt.slice(0, 120));
    res.status(201).json({ id });
  }),
);

pollsRouter.get(
  '/polls',
  staff,
  asyncHandler(async (req, res) => {
    const course = intParam(String(req.query.course_id));
    const section = intParam(String(req.query.section_id));
    if (!(await canReadClass(req.user!, course, section))) throw new HttpError(403, 'This is not your class');
    const rows = await db.all<PollRow & { answered: number; right_count: number }>(
      `SELECT p.*, (SELECT COUNT(*) FROM live_poll_answers a WHERE a.poll_id = p.id) AS answered,
              (SELECT COUNT(*) FROM live_poll_answers a WHERE a.poll_id = p.id AND a.option_key = p.correct_key) AS right_count
         FROM (${POLL} WHERE lp.course_id = ? AND lp.section_id = ? ORDER BY lp.opened_at DESC LIMIT 12) p ORDER BY p.opened_at DESC`,
      [course, section],
    );
    res.json({
      polls: rows.map(({ right_count, ...row }) => {
        const shown = view(row);
        return { ...shown, right_count: shown.final && shown.has_answer ? Number(right_count) : null };
      }),
    });
  }),
);

/** The question on now in one of the student's classes, or the last one of this hour. */
pollsRouter.get(
  '/polls/live',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    // Every open first page asks this, and nearly always there is nothing. That answer needs no query.
    const [asked, mine] = await Promise.all([classesWithQuestion('now'), classesOf(req.user!.id)]);
    if (!mine.some((key) => asked.has(key))) {
      res.json({ poll: null });
      return;
    }
    const poll = await db.one<PollRow & { my_answer: string | null; answered: number }>(
      `SELECT p.*, (SELECT option_key FROM live_poll_answers a WHERE a.poll_id = p.id AND a.student_id = ?) AS my_answer,
              (SELECT COUNT(*) FROM live_poll_answers a WHERE a.poll_id = p.id) AS answered
         FROM (${POLL}
               JOIN enrollments en ON en.course_id = lp.course_id AND en.section_id = lp.section_id AND en.student_id = ? AND en.status = 'active'
              WHERE lp.opened_at > now() - interval '60 minutes' ORDER BY (lp.status = 'open') DESC, lp.opened_at DESC LIMIT 1) p`,
      [req.user!.id, req.user!.id],
    );
    if (!poll) {
      res.json({ poll: null });
      return;
    }
    const shown = view(poll);
    // Early totals pull later answers towards the leader, so phones get them only at the end.
    res.json({ poll: { ...shown, counts: shown.final ? await countsFor(poll.id) : undefined } });
  }),
);

async function report(poll: PollRow) {
  const counts = await countsFor(poll.id);
  const enrolled = await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM enrollments WHERE course_id = ? AND section_id = ? AND status = 'active'", [poll.course_id, poll.section_id]);
  const shown = view(poll);
  const hidden = poll.hide_bars && shown.status === 'open';
  return {
    poll: shown,
    counts: hidden ? null : counts,
    answered: Object.values(counts).reduce((sum, n) => sum + n, 0),
    enrolled: Number(enrolled?.n ?? 0),
  };
}

/** The newest question of a class. The projector keeps this open and follows the teacher. */
pollsRouter.get(
  '/polls/screen',
  staff,
  asyncHandler(async (req, res) => {
    const course = intParam(String(req.query.course_id));
    const section = intParam(String(req.query.section_id));
    if (!(await canReadClass(req.user!, course, section))) throw new HttpError(403, 'This is not your class');
    const poll = await db.one<PollRow>(`${POLL} WHERE lp.course_id = ? AND lp.section_id = ? ORDER BY lp.opened_at DESC LIMIT 1`, [course, section]);
    res.json(poll ? await report(poll) : { poll: null, counts: {}, answered: 0, enrolled: 0 });
  }),
);

pollsRouter.get(
  '/polls/:id',
  staff,
  asyncHandler(async (req, res) => {
    res.json(await report(await loadPoll(req.user!, intParam(req.params.id), false)));
  }),
);

pollsRouter.put(
  '/polls/:id/answer',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(z.object({ option_key: z.string().min(1).max(4) }), req.body);
    const mine = await db.one<{ valid: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(lp.options) o WHERE o->>'key' = ?) AS valid
         FROM live_polls lp
         JOIN enrollments en ON en.course_id = lp.course_id AND en.section_id = lp.section_id AND en.student_id = ? AND en.status = 'active'
        WHERE lp.id = ?`,
      [body.option_key, req.user!.id, id],
    );
    if (!mine) throw new HttpError(404, 'Question not found');
    if (!mine.valid) throw new HttpError(400, 'Choose one of the options');
    // The open check is inside the write, so a vote cannot slip in after the teacher closes it.
    const saved = await db.exec(
      `INSERT INTO live_poll_answers (poll_id, student_id, option_key)
       SELECT id, ?, ? FROM live_polls WHERE id = ? AND status = 'open' AND closes_at > now() FOR SHARE
       ON CONFLICT (poll_id, student_id) DO UPDATE SET option_key = excluded.option_key, answered_at = now()`,
      [req.user!.id, body.option_key, id],
    );
    if (!saved) throw new HttpError(409, 'This question closed before your answer arrived.');
    res.json({ ok: true });
  }),
);

pollsRouter.post(
  '/polls/:id/close',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const poll = await loadPoll(req.user!, intParam(req.params.id));
    await db.exec("UPDATE live_polls SET status = 'closed', closed_at = now() WHERE id = ? AND status = 'open'", [poll.id]);
    res.json({ ok: true });
  }),
);

/** Show the answer. This also closes the question. */
pollsRouter.post(
  '/polls/:id/reveal',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const poll = await loadPoll(req.user!, intParam(req.params.id));
    await db.exec(
      "UPDATE live_polls SET status = 'closed', closed_at = COALESCE(closed_at, now()), revealed_at = COALESCE(revealed_at, now()) WHERE id = ?",
      [poll.id],
    );
    res.json({ ok: true });
  }),
);

pollsRouter.post(
  '/polls/:id/again',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const poll = await loadPoll(req.user!, intParam(req.params.id));
    const id = await transaction((tx) => open(tx, { ...poll, teacher_id: req.user!.id }));
    audit(req.user!.id, 'open', 'class_question', id, poll.prompt.slice(0, 120));
    res.status(201).json({ id });
  }),
);
