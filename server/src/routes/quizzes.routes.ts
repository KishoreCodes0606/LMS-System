import { Router } from 'express';
import { z } from 'zod';
import { db, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import type { SessionUser } from '../auth.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { canManageClass, canReadClass, classReach, isActiveInClass, isEnrolled, openSection } from '../services/access.js';
import { gradeQuestion, isAnswered, type QuestionType } from '../services/grading.js';
import { copyQuiz } from '../services/practice.js';
import { aiHealth } from '../services/aiClient.js';
import { commentsOn } from '../services/comments.js';
import { enrolledStudentIds, notifyUsers } from '../services/notify.js';

export const quizzesRouter = Router();
quizzesRouter.use(authenticate);

interface QuestionRow {
  id: number;
  quiz_id: number;
  type: QuestionType;
  prompt: string;
  options: Array<{ key: string; text: string }>;
  correct_answers: string[];
  marks: number;
  negative_marks: number;
  position: number;
}

interface QuizRow {
  id: number;
  course_id: number;
  section_id: number;
  semester_id: number;
  teacher_id: number;
  title: string;
  total_marks: number;
  duration_minutes: number;
  max_attempts: number;
  start_at: string;
  end_at: string;
  is_published: boolean;
  results_released: boolean;
  result_visibility: 'immediate' | 'after_release';
  randomize: boolean;
}

interface AttemptRow {
  id: number;
  quiz_id: number;
  student_id: number;
  attempt_no: number;
  started_at: string;
  expires_at: string;
  submitted_at: string | null;
  status: 'in_progress' | 'submitted' | 'evaluated';
  score: number | null;
  max_marks: number | null;
}

const questionSchema = z
  .object({
    type: z.enum(['mcq', 'multiple_select', 'true_false', 'short_answer']),
    prompt: z.string().min(3).max(2000),
    options: z
      .array(z.object({ key: z.string().min(1).max(4), text: z.string().min(1).max(500) }))
      .max(8)
      .optional()
      .default([]),
    correct_answers: z.array(z.string().max(200)).max(8).optional().default([]),
    marks: z.coerce.number().min(0.5).max(100).optional().default(1),
    negative_marks: z.coerce.number().min(0).max(100).optional().default(0),
    position: z.coerce.number().int().min(0).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'mcq') {
      if (value.options.length < 2) ctx.addIssue({ code: 'custom', message: 'An MCQ needs at least two options' });
      if (value.correct_answers.length !== 1) ctx.addIssue({ code: 'custom', message: 'An MCQ needs one correct option' });
    }
    if (value.type === 'multiple_select') {
      if (value.options.length < 2) ctx.addIssue({ code: 'custom', message: 'Add at least two options' });
      if (value.correct_answers.length < 1) ctx.addIssue({ code: 'custom', message: 'Choose the correct options' });
    }
    if (value.type === 'true_false') {
      if (value.correct_answers.length !== 1 || !['true', 'false'].includes(value.correct_answers[0])) {
        ctx.addIssue({ code: 'custom', message: 'Choose true or false' });
      }
    }
    if (value.negative_marks > value.marks) {
      ctx.addIssue({ code: 'custom', message: 'Negative marks cannot exceed the question marks' });
    }
    // True/false has no option list; its value is checked above.
    if (value.type === 'mcq' || value.type === 'multiple_select') {
      const keys = new Set(value.options.map((option) => option.key));
      for (const key of value.correct_answers) {
        if (!keys.has(key)) ctx.addIssue({ code: 'custom', message: 'A correct answer is not an option' });
      }
    }
  });

async function loadQuiz(id: number): Promise<QuizRow> {
  const quiz = await db.one<QuizRow>(
    `SELECT q.*, c.code, c.title AS course_title, s.name AS section_name
       FROM quizzes q JOIN courses c ON c.id = q.course_id JOIN sections s ON s.id = q.section_id
      WHERE q.id = ?`,
    [id],
  );
  if (!quiz) throw new HttpError(404, 'Quiz not found');
  return quiz;
}

async function assertCanRead(user: SessionUser, quiz: QuizRow): Promise<void> {
  if (!(await canReadClass(user, quiz.course_id, quiz.section_id))) throw new HttpError(403, 'This is not your quiz');
}

async function assertCanManage(user: SessionUser, quiz: QuizRow): Promise<void> {
  if (!(await canManageClass(user, quiz.course_id, quiz.section_id))) throw new HttpError(403, 'This is not your quiz');
}

/** Answers travel over a network, so a save may arrive shortly after the deadline. */
const SUBMIT_GRACE_MS = 60_000;

/** A finished attempt shows its result at once, or after the teacher releases it. */
function resultVisible(quiz: QuizRow, attempt: AttemptRow | undefined): boolean {
  if (!attempt || attempt.status === 'in_progress') return false;
  return quiz.results_released || quiz.result_visibility === 'immediate';
}

/**
 * Which answers were right. Hidden while the student could still use it in another attempt, although the
 * total is shown already.
 */
async function detailsVisible(quiz: QuizRow, attempt: AttemptRow | undefined): Promise<boolean> {
  if (!attempt || !resultVisible(quiz, attempt)) return false;
  if (new Date(quiz.end_at).getTime() <= Date.now()) return true;
  const used = await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?', [quiz.id, attempt.student_id]);
  return Number(used?.n) >= quiz.max_attempts;
}

/** The attempt as its student may see it: no score before the result is visible. */
function studentView(quiz: QuizRow, attempt: AttemptRow): AttemptRow {
  return resultVisible(quiz, attempt) ? attempt : { ...attempt, score: null, feedback: null } as AttemptRow;
}

async function questionsFor(quizId: number): Promise<QuestionRow[]> {
  return db.all<QuestionRow>('SELECT * FROM quiz_questions WHERE quiz_id = ? ORDER BY position, id', [quizId]);
}

/** Recalculate the quiz total from its questions, so the header never drifts. */
async function syncTotal(quizId: number): Promise<number> {
  const row = await db.one<{ total: number }>(
    'SELECT COALESCE(SUM(marks), 0) AS total FROM quiz_questions WHERE quiz_id = ?',
    [quizId],
  );
  const total = Number(row?.total ?? 0);
  await db.exec('UPDATE quizzes SET total_marks = ? WHERE id = ?', [total, quizId]);
  return total;
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Score an attempt from its saved answers and finalise it if time has run out. */
export async function finalizeAttempt(attemptId: number): Promise<AttemptRow> {
  const attempt = await db.one<AttemptRow>('SELECT * FROM quiz_attempts WHERE id = ?', [attemptId]);
  if (!attempt) throw new HttpError(404, 'Attempt not found');
  if (attempt.status !== 'in_progress') return attempt;
  const questions = await questionsFor(attempt.quiz_id);
  const answers = await db.all<{ question_id: number; answer: string[] }>(
    'SELECT question_id, answer FROM quiz_answers WHERE attempt_id = ?',
    [attemptId],
  );
  const byQuestion = new Map(answers.map((row) => [Number(row.question_id), row.answer ?? []]));
  let score = 0;
  let manualPending = false;

  await transaction(async (tx) => {
    const rows = questions.map((question) => {
      const answer = byQuestion.get(Number(question.id)) ?? [];
      if (question.type === 'short_answer') {
        if (isAnswered(answer)) manualPending = true;
        return { id: question.id, answer, marks: null, correct: null, written: true };
      }
      const graded = gradeQuestion(question, answer);
      score += graded.marks;
      return { id: question.id, answer, marks: graded.marks, correct: graded.correct, written: false };
    });
    await tx.exec(
      `INSERT INTO quiz_answers (attempt_id, question_id, answer, awarded_marks, is_correct)
       SELECT ?::int, x.id, x.answer, x.marks, x.correct
         FROM jsonb_to_recordset(?::jsonb) AS x(id int, answer jsonb, marks numeric, correct boolean, written boolean)
       ON CONFLICT (attempt_id, question_id) DO UPDATE SET answer = excluded.answer, awarded_marks = excluded.awarded_marks, is_correct = excluded.is_correct`,
      [attemptId, JSON.stringify(rows.filter((row) => !row.written || !byQuestion.has(Number(row.id))))],
    );
    await tx.exec(
      `UPDATE quiz_attempts SET status = ?, submitted_at = now(), score = ?, max_marks = ?
        WHERE id = ?`,
      [manualPending ? 'submitted' : 'evaluated', score, attempt.max_marks, attemptId],
    );
    await copyQuiz(tx, attempt.quiz_id);
  });

  return (await db.one<AttemptRow>('SELECT * FROM quiz_attempts WHERE id = ?', [attemptId]))!;
}

async function loadOwnAttempt(userId: number, attemptId: number): Promise<AttemptRow> {
  const attempt = await db.one<AttemptRow>('SELECT * FROM quiz_attempts WHERE id = ?', [attemptId]);
  if (!attempt) throw new HttpError(404, 'Attempt not found');
  if (Number(attempt.student_id) !== userId) throw new HttpError(403, 'This is not your attempt');
  if (attempt.status === 'in_progress' && new Date(attempt.expires_at).getTime() + SUBMIT_GRACE_MS <= Date.now()) {
    return finalizeAttempt(attempt.id);
  }
  return attempt;
}

// ---- Teacher and staff quiz management -------------------------------------

quizzesRouter.get(
  '/quizzes',
  asyncHandler(async (req, res) => {
    const base = `SELECT q.*, c.code, c.title AS course_title, s.name AS section_name,
                         u.full_name AS teacher_name,
                         (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = q.id) AS question_count
                    FROM quizzes q
                    JOIN courses c ON c.id = q.course_id
                    JOIN sections s ON s.id = q.section_id
                    JOIN users u ON u.id = q.teacher_id`;
    if (req.user!.role === 'student') {
      const rows = await db.all(
        `${base}
          JOIN enrollments e ON e.course_id = q.course_id AND e.section_id = q.section_id
                            AND e.student_id = ? AND e.status = 'active'
         WHERE q.is_published = TRUE
         ORDER BY q.start_at DESC`,
        [req.user!.id],
      );
      const attempts = await db.all<{
        id: number;
        quiz_id: number;
        status: string;
        score: number | null;
        max_marks: number | null;
        started_at: string;
        submitted_at: string | null;
        expires_at: string;
        result_visibility: string;
        results_released: boolean;
      }>(
        `SELECT a.id, a.quiz_id, a.attempt_no, a.status, a.score, a.max_marks, a.started_at, a.submitted_at,
                a.expires_at, q.result_visibility, q.results_released
           FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id
          WHERE a.student_id = ? AND q.is_published = TRUE
          ORDER BY a.started_at DESC`,
        [req.user!.id],
      );
      // A score stays hidden until the teacher releases it, or the quiz is set to
      // show results at once. Correct answers are never part of this list.
      res.json({
        quizzes: rows,
        attempts: attempts.map(({ result_visibility, results_released, ...attempt }) => ({
          ...attempt,
          score:
            results_released || (result_visibility === 'immediate' && attempt.status !== 'in_progress')
              ? attempt.score
              : null,
          max_marks: results_released || result_visibility === 'immediate' ? attempt.max_marks : null,
        })),
      });
      return;
    }
    const reach = classReach(req.user!, 'q');
    res.json({
      quizzes: await db.all(`${base} WHERE ${reach.sql} AND ${openSection('s')} ORDER BY q.created_at DESC`, reach.params),
    });
  }),
);

quizzesRouter.post(
  '/quizzes',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        course_id: z.coerce.number().int().positive(),
        section_id: z.coerce.number().int().positive(),
        title: z.string().min(2).max(200),
        description: z.string().max(2000).optional().default(''),
        instructions: z.string().max(2000).optional().default(''),
        start_at: z.string().min(8),
        end_at: z.string().min(8),
        duration_minutes: z.coerce.number().int().min(1).max(300).default(30),
        max_attempts: z.coerce.number().int().min(1).max(5).default(1),
        randomize: z.boolean().optional().default(false),
        result_visibility: z.enum(['immediate', 'after_release']).optional().default('after_release'),
        passing_marks: z.coerce.number().int().min(0).optional().nullable(),
      }),
      req.body,
    );
    if (!(await canManageClass(req.user!, body.course_id, body.section_id))) throw new HttpError(403, 'Not your subject');
    if (new Date(body.end_at).getTime() <= new Date(body.start_at).getTime()) {
      throw new HttpError(400, 'The end must be after the start');
    }
    const section = await db.one<{ semester_id: number }>('SELECT semester_id FROM sections WHERE id = ?', [
      body.section_id,
    ]);
    if (!section) throw new HttpError(400, 'Section does not exist');
    const id = await db.insert(
      `INSERT INTO quizzes (course_id, section_id, semester_id, teacher_id, title, description, instructions,
         start_at, end_at, duration_minutes, max_attempts, randomize, result_visibility, passing_marks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        body.course_id,
        body.section_id,
        section.semester_id,
        req.user!.id,
        body.title,
        body.description,
        body.instructions,
        body.start_at,
        body.end_at,
        body.duration_minutes,
        body.max_attempts,
        body.randomize,
        body.result_visibility,
        body.passing_marks ?? null,
      ],
    );
    audit(req.user!.id, 'create', 'quiz', id, body.title);
    res.status(201).json({ id });
  }),
);

quizzesRouter.get(
  '/quizzes/:id',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const quiz = await loadQuiz(id);
    const questions = await questionsFor(id);

    if (req.user!.role === 'student') {
      if (!(await isEnrolled(req.user!.id, quiz.course_id, quiz.section_id)) || !quiz.is_published) throw new HttpError(403, 'This quiz is not open to you');
    } else {
      await assertCanRead(req.user!, quiz);
    }

    const attempt = await db.one<AttemptRow>(
      `SELECT * FROM quiz_attempts WHERE quiz_id = ? AND student_id = ? ORDER BY attempt_no DESC LIMIT 1`,
      [id, req.user!.id],
    );
    const attemptCount = Number(
      (
        await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?', [
          id,
          req.user!.id,
        ])
      )?.n ?? 0,
    );

    const showDetails = await detailsVisible(quiz, attempt);
    const answers =
      attempt && req.user!.role === 'student'
        ? await db.all<{ question_id: number; answer: string[] }>(
            // Marks and comments of the teacher come with the result, not before it.
            `SELECT question_id, answer${showDetails && attempt.status === 'evaluated' ? ', awarded_marks, feedback, ai_helped' : ''}
               FROM quiz_answers WHERE attempt_id = ?`,
            [attempt.id],
          )
        : [];

    const isStudent = req.user!.role === 'student';
    const answersVisible = !isStudent || showDetails;

    // Questions are sent only after an attempt starts, so the timer covers reading them.
    const readable = isStudent && !attempt ? [] : questions;
    const studentQuestions = (quiz.randomize ? shuffle(readable) : readable).map((question) => {
      const base = {
        id: question.id,
        type: question.type,
        prompt: question.prompt,
        options: question.options ?? [],
        marks: Number(question.marks),
        position: question.position,
      };
      if (!answersVisible) {
        return { ...base, negative_marks: Number(question.negative_marks) };
      }
      return {
        ...base,
        negative_marks: Number(question.negative_marks),
        correct_answers: question.correct_answers ?? [],
      };
    });

    res.json({
      quiz: {
        ...quiz,
        question_count: questions.length,
        can_start:
          req.user!.role === 'student' &&
          quiz.is_published &&
          new Date(quiz.start_at).getTime() <= Date.now() &&
          new Date(quiz.end_at).getTime() > Date.now() &&
          attemptCount < quiz.max_attempts &&
          (!attempt || attempt.status !== 'in_progress') &&
          (await isActiveInClass(req.user!.id, quiz.course_id, quiz.section_id)),
      },
      questions: studentQuestions,
      attempt:
        attempt && isStudent ? studentView(quiz, attempt) : (attempt ?? null),
      attempt_count: attemptCount,
      saved_answers: answers,
      marked_questions:
        attempt && req.user!.role === 'student'
          ? (
              await db.all<{ question_id: number }>(
                'SELECT question_id FROM quiz_answers WHERE attempt_id = ? AND marked_for_review',
                [attempt.id],
              )
            ).map((row) => Number(row.question_id))
          : [],
      server_time: new Date().toISOString(),
    });
  }),
);

quizzesRouter.put(
  '/quizzes/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const quiz = await loadQuiz(id);
    await assertCanManage(req.user!, quiz);
    const body = parse(
      z.object({
        title: z.string().min(2).max(200).optional(),
        description: z.string().max(2000).optional(),
        instructions: z.string().max(2000).optional(),
        start_at: z.string().min(8).optional(),
        end_at: z.string().min(8).optional(),
        duration_minutes: z.coerce.number().int().min(1).max(300).optional(),
        max_attempts: z.coerce.number().int().min(1).max(5).optional(),
        randomize: z.boolean().optional(),
        result_visibility: z.enum(['immediate', 'after_release']).optional(),
        passing_marks: z.coerce.number().int().min(0).nullable().optional(),
        is_published: z.boolean().optional(),
        results_released: z.boolean().optional(),
      }),
      req.body,
    );
    const startAt = body.start_at ?? quiz.start_at;
    const endAt = body.end_at ?? quiz.end_at;
    if (new Date(endAt).getTime() <= new Date(startAt).getTime()) {
      throw new HttpError(400, 'The end must be after the start');
    }
    if (body.is_published === true && Number(quiz.total_marks ?? 0) <= 0) {
      throw new HttpError(400, 'Add at least one question before publishing');
    }
    await db.exec(
      `UPDATE quizzes SET title = ?, description = ?, instructions = ?, start_at = ?, end_at = ?,
              duration_minutes = ?, max_attempts = ?, randomize = ?, result_visibility = ?,
              passing_marks = ?, is_published = ?, results_released = ?
        WHERE id = ?`,
      [
        body.title ?? quiz.title,
        body.description ?? (quiz as unknown as Record<string, string>).description ?? '',
        body.instructions ?? (quiz as unknown as Record<string, string>).instructions ?? '',
        startAt,
        endAt,
        body.duration_minutes ?? quiz.duration_minutes,
        body.max_attempts ?? quiz.max_attempts,
        body.randomize ?? quiz.randomize,
        body.result_visibility ?? quiz.result_visibility,
        body.passing_marks !== undefined ? body.passing_marks : (quiz as unknown as Record<string, number>).passing_marks,
        body.is_published ?? quiz.is_published,
        body.results_released ?? quiz.results_released,
        id,
      ],
    );
    audit(req.user!.id, 'update', 'quiz', id, body.title ?? quiz.title);

    if (body.is_published === true && quiz.is_published === false) {
      const recipients = await enrolledStudentIds(quiz.course_id, quiz.section_id);
      await notifyUsers(recipients, {
        type: 'quiz_published',
        title: 'New quiz available',
        body: `${quiz.title} is open until ${new Date(endAt).toLocaleString()}.`,
        link: '/quiz',
        courseId: quiz.course_id,
        dedupeKey: `quiz-published-${id}`,
      });
    }
    if (body.results_released === true) {
      const recipients = await db.all<{ student_id: number }>(
        'SELECT DISTINCT student_id FROM quiz_attempts WHERE quiz_id = ?',
        [id],
      );
      await notifyUsers(recipients.map((row) => row.student_id), {
        type: 'quiz_result',
        title: 'Quiz result released',
        body: `Your result for ${quiz.title} is ready.`,
        link: '/quiz',
        courseId: quiz.course_id,
        dedupeKey: `quiz-result-${id}`,
      });
    }
    res.json({ ok: true });
  }),
);

quizzesRouter.delete(
  '/quizzes/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const quiz = await loadQuiz(id);
    await assertCanManage(req.user!, quiz);
    const attempts = Number(
      (await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM quiz_attempts WHERE quiz_id = ?', [id]))?.n ?? 0,
    );
    if (attempts > 0) throw new HttpError(409, 'This quiz has student attempts. Keep it for the record.');
    await db.exec('DELETE FROM quizzes WHERE id = ?', [id]);
    audit(req.user!.id, 'delete', 'quiz', id, quiz.title);
    res.json({ ok: true });
  }),
);

quizzesRouter.post(
  '/quizzes/:id/questions',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const quiz = await loadQuiz(id);
    await assertCanManage(req.user!, quiz);
    const body = parse(questionSchema, req.body);
    const last = await db.one<{ position: number }>(
      'SELECT COALESCE(MAX(position), -1) AS position FROM quiz_questions WHERE quiz_id = ?',
      [id],
    );
    const questionId = await db.insert(
      `INSERT INTO quiz_questions (quiz_id, type, prompt, options, correct_answers, marks, negative_marks, position)
       VALUES (?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?)`,
      [
        id,
        body.type,
        body.prompt,
        JSON.stringify(body.options),
        JSON.stringify(body.correct_answers),
        body.marks,
        body.negative_marks,
        body.position ?? Number(last?.position ?? -1) + 1,
      ],
    );
    await syncTotal(id);
    audit(req.user!.id, 'create', 'quiz_question', questionId, `${body.type} on quiz ${id}`);
    res.status(201).json({ id: questionId });
  }),
);

/** A question is part of the record once answered: changing it would alter past results. */
async function assertUnanswered(questionId: number): Promise<void> {
  const answered = await db.one('SELECT 1 AS ok FROM quiz_answers WHERE question_id = ? LIMIT 1', [questionId]);
  if (answered) throw new HttpError(409, 'Students have answered this question, so it cannot be changed');
}

quizzesRouter.put(
  '/quiz-questions/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const questionId = intParam(req.params.id);
    const existing = await db.one<QuestionRow>('SELECT * FROM quiz_questions WHERE id = ?', [questionId]);
    if (!existing) throw new HttpError(404, 'Question not found');
    const quiz = await loadQuiz(existing.quiz_id);
    await assertCanManage(req.user!, quiz);
    await assertUnanswered(questionId);
    const body = parse(questionSchema, req.body);
    await db.exec(
      `UPDATE quiz_questions SET type = ?, prompt = ?, options = ?::jsonb, correct_answers = ?::jsonb,
              marks = ?, negative_marks = ?, position = ? WHERE id = ?`,
      [
        body.type,
        body.prompt,
        JSON.stringify(body.options),
        JSON.stringify(body.correct_answers),
        body.marks,
        body.negative_marks,
        body.position ?? existing.position,
        questionId,
      ],
    );
    await syncTotal(quiz.id);
    audit(req.user!.id, 'update', 'quiz_question', questionId, `quiz ${quiz.id}`);
    res.json({ ok: true });
  }),
);

quizzesRouter.delete(
  '/quiz-questions/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const questionId = intParam(req.params.id);
    const existing = await db.one<QuestionRow>('SELECT * FROM quiz_questions WHERE id = ?', [questionId]);
    if (!existing) throw new HttpError(404, 'Question not found');
    const quiz = await loadQuiz(existing.quiz_id);
    await assertCanManage(req.user!, quiz);
    await assertUnanswered(questionId);
    await db.exec('DELETE FROM quiz_questions WHERE id = ?', [questionId]);
    await syncTotal(quiz.id);
    audit(req.user!.id, 'delete', 'quiz_question', questionId, `quiz ${quiz.id}`);
    res.json({ ok: true });
  }),
);

// ---- Student attempts ------------------------------------------------------

quizzesRouter.post(
  '/quizzes/:id/attempts',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const quiz = await loadQuiz(id);
    if (!quiz.is_published) throw new HttpError(403, 'This quiz is not published');
    const now = Date.now();
    if (new Date(quiz.start_at).getTime() > now) throw new HttpError(409, 'This quiz has not started yet');
    if (new Date(quiz.end_at).getTime() <= now) throw new HttpError(409, 'This quiz has ended');

    const enrolled = await db.one(
      `SELECT 1 AS ok FROM enrollments
        WHERE student_id = ? AND course_id = ? AND section_id = ? AND status = 'active'`,
      [req.user!.id, quiz.course_id, quiz.section_id],
    );
    if (!enrolled) throw new HttpError(403, 'You are not enrolled in this class');

    const open = await db.one<AttemptRow>(
      "SELECT * FROM quiz_attempts WHERE quiz_id = ? AND student_id = ? AND status = 'in_progress'",
      [id, req.user!.id],
    );
    if (open) {
      res.json({ attempt: open, resumed: true });
      return;
    }

    const count = Number(
      (
        await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?', [
          id,
          req.user!.id,
        ])
      )?.n ?? 0,
    );
    if (count >= quiz.max_attempts) throw new HttpError(409, 'You have used every allowed attempt');

    const attempt = await db.one<AttemptRow>(
      `INSERT INTO quiz_attempts (quiz_id, student_id, attempt_no, started_at, expires_at, max_marks)
       VALUES (?, ?, ?, now(), LEAST(now() + (? || ' minutes')::interval, ?::timestamptz), ?)
       RETURNING *`,
      [id, req.user!.id, count + 1, String(quiz.duration_minutes), quiz.end_at, quiz.total_marks],
    );
    audit(req.user!.id, 'start', 'quiz_attempt', attempt?.id ?? null, `quiz ${id}`);
    res.status(201).json({ attempt, resumed: false });
  }),
);

quizzesRouter.get(
  '/quiz-attempts/:id',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const attempt = await loadOwnAttempt(req.user!.id, intParam(req.params.id));
    const quiz = await loadQuiz(attempt.quiz_id);
    const rows = await db.all<{ question_id: number; answer: string[]; marked_for_review: boolean }>(
      'SELECT question_id, answer, awarded_marks, is_correct, feedback, marked_for_review FROM quiz_answers WHERE attempt_id = ?',
      [attempt.id],
    );
    const answers = (await detailsVisible(quiz, attempt))
      ? rows
      : rows.map((row) => ({ ...row, awarded_marks: null, is_correct: null, feedback: null }));
    res.json({
      attempt: studentView(quiz, attempt),
      quiz: {
        id: quiz.id,
        title: quiz.title,
        duration_minutes: quiz.duration_minutes,
        result_visibility: quiz.result_visibility,
        results_released: quiz.results_released,
      },
      answers,
      server_time: new Date().toISOString(),
    });
  }),
);

quizzesRouter.put(
  '/quiz-attempts/:id',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const attempt = await loadOwnAttempt(req.user!.id, intParam(req.params.id));
    if (attempt.status !== 'in_progress') throw new HttpError(409, 'This attempt is already submitted');
    const body = parse(
      z.object({
        answers: z
          .array(
            z.object({
              question_id: z.coerce.number().int().positive(),
              answer: z.array(z.string().max(2000)).max(10).optional().default([]),
            }),
          )
          .max(200)
          .optional()
          .default([]),
        marked_question_ids: z.array(z.coerce.number().int().positive()).max(200).optional().default([]),
      }),
      req.body,
    );
    const owned = new Set((await questionsFor(attempt.quiz_id)).map((question) => Number(question.id)));
    for (const answer of body.answers) {
      if (!owned.has(answer.question_id)) throw new HttpError(400, 'A question is not part of this quiz');
    }
    for (const questionId of body.marked_question_ids) {
      if (!owned.has(questionId)) throw new HttpError(400, 'A marked question is not part of this quiz');
    }
    if (body.answers.length || body.marked_question_ids.length) {
      await transaction(async (tx) => {
        // An answer that arrives while the attempt is being handed in must not slip in behind it.
        const now = await tx.one<{ status: string }>('SELECT status FROM quiz_attempts WHERE id = ? FOR UPDATE', [attempt.id]);
        if (now?.status !== 'in_progress') throw new HttpError(409, 'This attempt is already submitted');
        // Clear the flag first, then set it only for the submitted list. This keeps
        // the flag stable across refreshes and makes un-marking work.
        await tx.exec('UPDATE quiz_answers SET marked_for_review = FALSE WHERE attempt_id = ?', [attempt.id]);
        // One statement for all of them: a phone sends every answer again with each change.
        if (body.answers.length) {
          await tx.exec(
            `INSERT INTO quiz_answers (attempt_id, question_id, answer)
             SELECT DISTINCT ON (1, 2) ?::int, (x->>'question_id')::int, x->'answer' FROM jsonb_array_elements(?::jsonb) x
             ON CONFLICT (attempt_id, question_id) DO UPDATE SET answer = excluded.answer`,
            [attempt.id, JSON.stringify(body.answers)],
          );
        }
        if (body.marked_question_ids.length) {
          await tx.exec(
            `INSERT INTO quiz_answers (attempt_id, question_id, answer, marked_for_review)
             SELECT DISTINCT ?::int, unnest(?::int[]), '[]'::jsonb, TRUE
             ON CONFLICT (attempt_id, question_id) DO UPDATE SET marked_for_review = TRUE`,
            [attempt.id, body.marked_question_ids],
          );
        }
      });
    }
    res.json({ ok: true, saved_at: new Date().toISOString(), expires_at: attempt.expires_at });
  }),
);

quizzesRouter.post(
  '/quiz-attempts/:id/submit',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const attempt = await loadOwnAttempt(req.user!.id, intParam(req.params.id));
    const quiz = await loadQuiz(attempt.quiz_id);
    if (attempt.status !== 'in_progress') {
      // Duplicate submit: return the stored result instead of grading again.
      res.json({ attempt: studentView(quiz, attempt), duplicate: true });
      return;
    }
    const finalized = await finalizeAttempt(attempt.id);
    audit(req.user!.id, 'submit', 'quiz_attempt', attempt.id, `quiz ${attempt.quiz_id}`);
    res.json({ attempt: studentView(quiz, finalized), duplicate: false });
  }),
);

// ---- Results and analytics -------------------------------------------------

quizzesRouter.get(
  '/quizzes/:id/attempts',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const quiz = await loadQuiz(id);
    await assertCanRead(req.user!, quiz);
    const attempts = await db.all(
      `SELECT a.*, u.full_name, u.institutional_id
         FROM quiz_attempts a JOIN users u ON u.id = a.student_id
        WHERE a.quiz_id = ? ORDER BY a.submitted_at DESC NULLS LAST, a.started_at`,
      [id],
    );
    const notAttempted = await db.all(
      `SELECT u.id, u.full_name, u.institutional_id
         FROM enrollments e JOIN users u ON u.id = e.student_id
        WHERE e.course_id = ? AND e.section_id = ? AND e.status = 'active'
          AND NOT EXISTS (SELECT 1 FROM quiz_attempts a WHERE a.quiz_id = ? AND a.student_id = u.id)
        ORDER BY u.full_name`,
      [quiz.course_id, quiz.section_id, id],
    );
    const stats = await db.one<{
      participants: number;
      average: number | null;
      highest: number | null;
      lowest: number | null;
      total_students: number;
    }>(
      `SELECT COUNT(*) AS participants, AVG(score) AS average, MAX(score) AS highest, MIN(score) AS lowest,
              (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = ? AND e.section_id = ? AND e.status = 'active') AS total_students
         FROM quiz_attempts WHERE quiz_id = ? AND status <> 'in_progress'`,
      [quiz.course_id, quiz.section_id, id],
    );
    res.json({ attempts, not_attempted: notAttempted, stats, quiz });
  }),
);

quizzesRouter.get(
  '/quiz-attempts/:id/detail',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const attempt = await db.one<AttemptRow>('SELECT * FROM quiz_attempts WHERE id = ?', [intParam(req.params.id)]);
    if (!attempt) throw new HttpError(404, 'Attempt not found');
    const quiz = await loadQuiz(attempt.quiz_id);
    await assertCanRead(req.user!, quiz);
    const student = await db.one('SELECT full_name, institutional_id FROM users WHERE id = ?', [attempt.student_id]);
    const questions = await questionsFor(quiz.id);
    const answers = await db.all<{ question_id: number; answer: string[]; awarded_marks: number | null; is_correct: boolean | null; feedback: string | null }>(
      'SELECT question_id, answer, awarded_marks, is_correct, feedback, ai_helped FROM quiz_answers WHERE attempt_id = ?',
      [attempt.id],
    );
    res.json({ attempt, quiz, student, questions, answers, suggestions_available: (await aiHealth())?.tutor_provider === 'local' });
  }),
);

/** Suggested comments on one written answer. They change nothing: the teacher picks, edits and marks. */
quizzesRouter.post(
  '/quiz-attempts/:id/suggestions',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const { question_id } = parse(z.object({ question_id: z.coerce.number().int().positive() }), req.body);
    const attempt = await db.one<AttemptRow>('SELECT * FROM quiz_attempts WHERE id = ?', [intParam(req.params.id)]);
    if (!attempt || attempt.status === 'in_progress') throw new HttpError(404, 'Attempt not found');
    const quiz = await loadQuiz(attempt.quiz_id);
    await assertCanManage(req.user!, quiz);
    const row = await db.one<{ prompt: string; answer: string[] }>(
      `SELECT q.prompt, a.answer FROM quiz_questions q JOIN quiz_answers a ON a.question_id = q.id AND a.attempt_id = ?
        WHERE q.id = ? AND q.quiz_id = ? AND q.type = 'short_answer'`,
      [attempt.id, question_id, quiz.id],
    );
    if (!row) throw new HttpError(404, 'This question has no written answer');
    const points = await commentsOn({ userId: req.user!.id, task: row.prompt, work: (row.answer ?? []).join(' '), least: 4, courseId: quiz.course_id, sectionId: quiz.section_id });
    audit(req.user!.id, 'suggest', 'quiz_answer', attempt.id, `question ${question_id}, ${points.length} comments`);
    res.json({ points });
  }),
);

quizzesRouter.post(
  '/quiz-attempts/:id/evaluate',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const attemptId = intParam(req.params.id);
    const attempt = await db.one<AttemptRow>('SELECT * FROM quiz_attempts WHERE id = ?', [attemptId]);
    if (!attempt) throw new HttpError(404, 'Attempt not found');
    const quiz = await loadQuiz(attempt.quiz_id);
    await assertCanManage(req.user!, quiz);
    const body = parse(
      z.object({
        feedback: z.string().max(2000).optional(),
        answers: z
          .array(
            z.object({
              question_id: z.coerce.number().int().positive(),
              awarded_marks: z.coerce.number().min(0).max(100),
              feedback: z.string().max(1000).optional(),
              ai_helped: z.boolean().optional().default(false),
            }),
          )
          .max(200)
          .optional()
          .default([]),
      }),
      req.body,
    );
    const questions = await questionsFor(quiz.id);
    const byId = new Map(questions.map((question) => [Number(question.id), question]));
    for (const row of body.answers) {
      const question = byId.get(row.question_id);
      if (!question) throw new HttpError(400, 'A question is not part of this quiz');
      if (row.awarded_marks > Number(question.marks)) {
        throw new HttpError(400, 'Awarded marks are more than the question maximum');
      }
    }

    await transaction(async (tx) => {
      for (const row of body.answers) {
        await tx.exec(
          `UPDATE quiz_answers SET awarded_marks = ?, feedback = ?, ai_helped = ? WHERE attempt_id = ? AND question_id = ?`,
          [row.awarded_marks, row.feedback?.trim() || null, row.ai_helped && Boolean(row.feedback?.trim()), attemptId, row.question_id],
        );
      }
      const sum = await tx.one<{ total: number }>(
        'SELECT COALESCE(SUM(awarded_marks), 0) AS total FROM quiz_answers WHERE attempt_id = ?',
        [attemptId],
      );
      await tx.exec(
        `UPDATE quiz_attempts SET status = 'evaluated', score = ?, evaluated_by = ?, evaluated_at = now(),
                feedback = ? WHERE id = ?`,
        [Number(sum?.total ?? 0), req.user!.id, body.feedback ?? null, attemptId],
      );
    });
    audit(req.user!.id, 'evaluate', 'quiz_attempt', attemptId, `quiz ${quiz.id}`);
    // A student who has already seen the result hears about a corrected one.
    const after = await db.one<{ student_id: number; score: number }>('SELECT student_id, score FROM quiz_attempts WHERE id = ?', [attemptId]);
    if (after && attempt.status === 'evaluated' && Number(attempt.score) !== Number(after.score) && resultVisible(quiz, attempt)) {
      await notifyUsers([after.student_id], {
        type: 'quiz_result',
        title: 'A quiz mark was corrected',
        body: `Your score in ${quiz.title} is now ${after.score}.`,
        link: '/quiz',
        courseId: quiz.course_id,
        dedupeKey: `quiz-corrected-${attemptId}-${Date.now()}`,
      });
    }
    res.json({ ok: true });
  }),
);

quizzesRouter.get(
  '/quizzes/:id/analytics',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const quiz = await loadQuiz(id);
    await assertCanRead(req.user!, quiz);
    const perQuestion = await db.all(
      `SELECT qq.id, qq.prompt, qq.marks,
              COUNT(qa.id) AS answered,
              COUNT(qa.id) FILTER (WHERE qa.is_correct) AS correct
         FROM quiz_questions qq
         LEFT JOIN (quiz_answers qa JOIN quiz_attempts at ON at.id = qa.attempt_id AND at.status <> 'in_progress')
                ON qa.question_id = qq.id AND jsonb_array_length(qa.answer) > 0
        WHERE qq.quiz_id = ?
        GROUP BY qq.id ORDER BY qq.position, qq.id`,
      [id],
    );
    res.json({ quiz, questions: perQuestion });
  }),
);
