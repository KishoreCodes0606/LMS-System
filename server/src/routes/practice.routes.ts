import { Router } from 'express';
import { z } from 'zod';
import { db, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { gradeQuestion, isAnswered, type QuestionType } from '../services/grading.js';
import { DAILY_LIMIT, GAP, MISSED_IN_CLASS, TODAY, visibleToStudent } from '../services/practice.js';

export const practiceRouter = Router();
practiceRouter.use('/practice', authenticate, requireRole('student'));

interface PoolRow {
  id: number;
  type: QuestionType;
  prompt: string;
  options: Array<{ key: string; text: string }>;
  course_id: number;
  code: string;
  course_title: string;
  due_on: string | null;
  due_in: number | null;
  last_correct: boolean | null;
  reviewed_days_ago: number | null;
  missed_in_class: boolean;
  missed_days_ago: number | null;
  missed_quiz: string | null;
  source_title: string | null;
  exam_in: number | null;
  exam_type: string | null;
}

const ago = (days: number): string => (days <= 0 ? 'earlier today' : days === 1 ? 'yesterday' : `${days} days ago`);
const ahead = (days: number): string => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);

/** Why this question was chosen. Every sentence comes from one stored fact. */
function reasonFor(row: PoolRow): string {
  if (row.missed_in_class) {
    const days = Number(row.missed_days_ago);
    return days <= 0 ? "You missed this in today's class." : `You missed this in class ${ago(days)}.`;
  }
  if (row.due_on) {
    const when = ago(Number(row.reviewed_days_ago ?? 0));
    if (row.last_correct === false) return `You missed this ${when}.`;
    return Number(row.due_in) <= 0 ? `You got this right ${when}, so it is time to check it again.` : `You got this right ${when}. This one is extra.`;
  }
  if (row.missed_quiz) return `You missed this in ${row.missed_quiz}.`;
  if (row.exam_in !== null && row.exam_in <= 30) return `New to you. Your ${row.code} ${String(row.exam_type).replace('_', ' ')} exam is ${ahead(row.exam_in)}.`;
  return row.source_title ? `New to you, from ${row.source_title}.` : 'New to you.';
}

/** Lower comes first: missed in class, missed last time, due again, missed in a quiz, new. */
function rank(row: PoolRow): number {
  if (row.missed_in_class) return 0;
  if (row.due_on) return row.last_correct === false ? 1 : 2;
  return row.missed_quiz ? 3 : 4;
}

practiceRouter.get(
  '/practice/today',
  asyncHandler(async (req, res) => {
    const student = req.user!.id;
    const courseId = Number(req.query.course_id) || null;
    const conceptId = Number(req.query.concept_id) || null;
    const filter = visibleToStudent(student);
    const rows = await db.all<PoolRow>(
      `SELECT t.*, (t.missed_at IS NOT NULL AND (t.last_reviewed_at IS NULL OR t.missed_at > t.last_reviewed_at)) AS missed_in_class,
              ${TODAY} - (t.missed_at AT TIME ZONE 'Asia/Kolkata')::date AS missed_days_ago
         FROM (
           SELECT pq.id, pq.type, pq.prompt, pq.options, pq.course_id, c.code, c.title AS course_title,
                  card.due_on::text AS due_on, card.due_on - ${TODAY} AS due_in, card.last_correct, card.last_reviewed_at,
                  ${TODAY} - (card.last_reviewed_at AT TIME ZONE 'Asia/Kolkata')::date AS reviewed_days_ago,
                  ${MISSED_IN_CLASS} AS missed_at,
                  (SELECT z.title FROM quiz_questions qq JOIN quizzes z ON z.id = qq.quiz_id
                     JOIN quiz_attempts qa ON qa.quiz_id = z.id AND qa.student_id = ? AND qa.status <> 'in_progress'
                     LEFT JOIN quiz_answers an ON an.attempt_id = qa.id AND an.question_id = qq.id
                    WHERE qq.id = pq.quiz_question_id AND an.is_correct IS NOT TRUE LIMIT 1) AS missed_quiz,
                  (SELECT r.title FROM ai_quizzes aq JOIN resources r ON r.id = aq.resource_id WHERE aq.id = pq.ai_quiz_id) AS source_title,
                  ex.exam_in, ex.exam_type
             FROM practice_questions pq
             JOIN courses c ON c.id = pq.course_id
             LEFT JOIN practice_cards card ON card.question_id = pq.id AND card.student_id = ?
             LEFT JOIN LATERAL (
               SELECT e.exam_date::date - ${TODAY} AS exam_in, e.exam_type FROM exams e
                 JOIN enrollments en ON en.course_id = e.course_id AND en.section_id = e.section_id AND en.student_id = ? AND en.status = 'active'
                WHERE e.course_id = pq.course_id AND e.is_published AND e.exam_date::date >= ${TODAY}
                ORDER BY e.exam_date LIMIT 1) ex ON TRUE
            WHERE (?::int IS NULL OR pq.course_id = ?::int)
              AND (?::int IS NULL OR EXISTS (SELECT 1 FROM question_concepts qc WHERE qc.question_id = pq.id AND qc.concept_id = ?::int))
              AND ${filter.sql}
         ) t`,
      [student, student, student, student, courseId, courseId, conceptId, conceptId, ...filter.params],
    );
    const done = await db.one<{ n: number }>(
      `SELECT COUNT(DISTINCT question_id) AS n FROM practice_reviews
        WHERE student_id = ? AND was_due AND (reviewed_at AT TIME ZONE 'Asia/Kolkata')::date = ${TODAY}`,
      [student],
    );
    const isReady = (row: PoolRow) => row.missed_in_class || row.due_on === null || Number(row.due_in) <= 0;
    const order = (a: PoolRow, b: PoolRow) =>
      rank(a) - rank(b) || Number(a.due_in ?? 0) - Number(b.due_in ?? 0) || (a.exam_in ?? 999) - (b.exam_in ?? 999) || a.id - b.id;
    const ready = rows.filter(isReady).sort(order);
    const later = rows.filter((row) => !isReady(row)).sort((a, b) => Number(a.due_in) - Number(b.due_in));
    const left = Math.max(0, DAILY_LIMIT - Number(done?.n ?? 0));
    const extra = req.query.extra === '1';
    const chosen = extra ? [...ready, ...later].slice(0, DAILY_LIMIT) : ready.slice(0, left);
    // The seven days ahead. Questions already due are not in the strip: they are today's work.
    const days = Array.from({ length: 7 }, (_, index) => ({ in_days: index + 1, count: later.filter((row) => Number(row.due_in) === index + 1).length }));
    res.json({
      questions: chosen.map((row) => ({
        id: row.id,
        type: row.type,
        prompt: row.prompt,
        options: row.type === 'true_false' ? [{ key: 'true', text: 'True' }, { key: 'false', text: 'False' }] : row.options,
        course_code: row.code,
        course_title: row.course_title,
        reason: reasonFor(row),
      })),
      done_today: Number(done?.n ?? 0),
      pool: rows.length,
      next_in_days: later[0] ? Number(later[0].due_in) : null,
      days,
      concept: conceptId ? ((await db.one<{ name: string }>('SELECT name FROM concepts WHERE id = ?', [conceptId]))?.name ?? null) : null,
    });
  }),
);

practiceRouter.post(
  '/practice/questions/:id/answer',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const student = req.user!.id;
    const body = parse(z.object({ answer: z.array(z.string().max(20)).min(1).max(6) }), req.body);
    const filter = visibleToStudent(student);
    const result = await transaction(async (tx) => {
      const question = await tx.one<{ type: QuestionType; correct_answers: string[]; explanation: string | null; missed_at: string | null }>(
        `SELECT pq.type, pq.correct_answers, pq.explanation, ${MISSED_IN_CLASS} AS missed_at
           FROM practice_questions pq WHERE pq.id = ? AND ${filter.sql}`,
        [student, id, ...filter.params],
      );
      if (!question) throw new HttpError(404, 'This question is not available for practice');
      if (!isAnswered(body.answer)) throw new HttpError(400, 'Choose an answer');
      await tx.exec(`INSERT INTO practice_cards (student_id, question_id, due_on) VALUES (?, ?, ${TODAY}) ON CONFLICT DO NOTHING`, [student, id]);
      // The lock makes two quick taps count once: the second sees the card already moved on.
      const card = (await tx.one<{ box: number; is_due: boolean; last_reviewed_at: string | null }>(
        `SELECT box, due_on <= ${TODAY} AS is_due, last_reviewed_at FROM practice_cards
          WHERE student_id = ? AND question_id = ? FOR UPDATE`,
        [student, id],
      ))!;
      const missed = question.missed_at !== null && (!card.last_reviewed_at || new Date(question.missed_at) > new Date(card.last_reviewed_at));
      const wasDue = card.is_due || missed;
      const correct = gradeQuestion(question, body.answer).correct === true;
      const box = !correct ? 1 : wasDue ? Math.min(card.box + 1, 5) : card.box;
      // Early practice of a question that is not due changes nothing.
      const moves = !correct || wasDue;
      const saved = await tx.one<{ returns_in_days: number }>(
        `UPDATE practice_cards SET box = ?, last_correct = ?, last_reviewed_at = now(),
                due_on = CASE WHEN ?::boolean THEN ${TODAY} + ?::int ELSE due_on END
          WHERE student_id = ? AND question_id = ? RETURNING due_on - ${TODAY} AS returns_in_days`,
        [box, correct, moves, GAP[box], student, id],
      );
      await tx.exec('INSERT INTO practice_reviews (student_id, question_id, answer, is_correct, was_due) VALUES (?, ?, ?::jsonb, ?, ?)', [
        student,
        id,
        JSON.stringify(body.answer),
        correct,
        wasDue,
      ]);
      return { correct, correct_answers: question.correct_answers, explanation: question.explanation, returns_in_days: Number(saved!.returns_in_days) };
    });
    res.json(result);
  }),
);
