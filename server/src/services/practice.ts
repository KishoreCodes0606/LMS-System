import crypto from 'node:crypto';
import { db, type Queryable } from '../db.js';

const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f'];

/** Days until a question returns, by box. A wrong answer goes back to box 1. */
export const GAP: Record<number, number> = { 1: 1, 2: 3, 3: 7, 4: 14, 5: 30 };
export const DAILY_LIMIT = 5;

/** The college's own calendar day, whatever the time zone of the server. */
export const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

interface DraftQuestion {
  question?: unknown;
  options?: unknown;
  answer?: unknown;
  explanation?: unknown;
  /** Left out by the teacher. It stays in the draft, so the numbers of the others never move. */
  rejected?: unknown;
}

/**
 * Copy the questions of an approved draft into the pool. Only inserts, so it is safe to repeat.
 * Options are shuffled once: the generator puts the right answer last every time.
 */
export async function copyDraft(q: Queryable, draftId: number): Promise<void> {
  const draft = await q.one<{ course_id: number; section_id: number | null; questions_json: string; concept_id: number | null; reviewed_by: number | null }>(
    `SELECT aq.course_id, r.section_id, aq.questions_json, aq.concept_id, aq.reviewed_by
       FROM ai_quizzes aq LEFT JOIN resources r ON r.id = aq.resource_id
      WHERE aq.id = ? AND aq.status = 'approved'`,
    [draftId],
  );
  if (!draft) return;
  let questions: DraftQuestion[];
  try {
    const parsed: unknown = JSON.parse(draft.questions_json);
    questions = Array.isArray(parsed) ? parsed : [];
  } catch {
    return;
  }
  for (const [position, item] of questions.entries()) {
    if (item?.rejected) continue;
    const prompt = String(item?.question ?? '').trim();
    const texts = Array.isArray(item?.options) ? item.options.map((option) => String(option).trim()) : [];
    const answer = String(item?.answer ?? '').trim();
    // A question that cannot be marked fairly is left out.
    if (!prompt || texts.length < 2 || texts.length > LETTERS.length || new Set(texts).size !== texts.length || !texts.includes(answer)) continue;
    const options = shuffle(texts).map((text, index) => ({ key: LETTERS[index], text }));
    await q.exec(
      `INSERT INTO practice_questions (course_id, section_id, ai_quiz_id, ai_position, type, prompt, options, correct_answers, explanation)
       VALUES (?, ?, ?, ?, 'mcq', ?, ?::jsonb, ?::jsonb, ?) ON CONFLICT DO NOTHING`,
      [
        draft.course_id,
        draft.section_id,
        draftId,
        position,
        prompt,
        JSON.stringify(options),
        JSON.stringify([options.find((option) => option.text === answer)!.key]),
        item.explanation ? String(item.explanation) : null,
      ],
    );
  }
  // Questions drafted for a concept of the course map belong to it from the start.
  if (draft.concept_id && draft.reviewed_by) {
    await q.exec(
      `INSERT INTO question_concepts (question_id, concept_id, tagged_by)
       SELECT id, ?, ? FROM practice_questions WHERE ai_quiz_id = ? ON CONFLICT DO NOTHING`,
      [draft.concept_id, draft.reviewed_by, draftId],
    );
  }
}

/** Copy a quiz once someone has finished it: from then on its questions can no longer change. */
export async function copyQuiz(q: Queryable, quizId: number): Promise<void> {
  await q.exec(
    `INSERT INTO practice_questions (course_id, section_id, quiz_question_id, type, prompt, options, correct_answers)
     SELECT z.course_id, z.section_id, qq.id, qq.type, qq.prompt, qq.options, qq.correct_answers
       FROM quiz_questions qq JOIN quizzes z ON z.id = qq.quiz_id
      WHERE qq.quiz_id = ? AND qq.type <> 'short_answer'
     ON CONFLICT DO NOTHING`,
    [quizId],
  );
}

/** Bring in everything approved or finished before this feature existed. */
export async function backfillPractice(): Promise<void> {
  for (const row of await db.all<{ id: number }>("SELECT id FROM ai_quizzes WHERE status = 'approved'")) {
    await copyDraft(db, row.id);
  }
  for (const row of await db.all<{ quiz_id: number }>("SELECT DISTINCT quiz_id FROM quiz_attempts WHERE status <> 'in_progress'")) {
    await copyQuiz(db, row.quiz_id);
  }
}

/** True when the same question is in a quiz that has not ended: showing it would give away the answer. */
export const inOpenQuiz = (alias: string): string => `EXISTS (
  SELECT 1 FROM quiz_questions oq JOIN quizzes oz ON oz.id = oq.quiz_id
   WHERE oz.course_id = ${alias}.course_id AND oz.end_at > now() - interval '1 minute'
     AND lower(btrim(oq.prompt)) = lower(btrim(${alias}.prompt)))`;

/**
 * Which pool questions a student may see at this moment. Used for the list and again when an
 * answer arrives, so a question that has become off limits cannot be answered either.
 */
export function visibleToStudent(studentId: number): { sql: string; params: unknown[] } {
  return {
    // First the subjects of the student, so that the questions of the rest of the college are never looked at.
    sql: `pq.course_id = ANY(ARRAY(SELECT own.course_id FROM enrollments own WHERE own.student_id = ? AND own.status = 'active'))
      AND EXISTS (
        SELECT 1 FROM enrollments en
         WHERE en.student_id = ? AND en.course_id = pq.course_id AND en.status = 'active'
           AND (pq.section_id IS NULL OR en.section_id = pq.section_id))
      AND (
        EXISTS (
          SELECT 1 FROM ai_quizzes aq LEFT JOIN resources r ON r.id = aq.resource_id
           WHERE aq.id = pq.ai_quiz_id AND aq.status = 'approved'
             AND (r.id IS NULL OR r.audience IN ('students', 'all')))
        OR EXISTS (
          SELECT 1 FROM quiz_questions qq
            JOIN quizzes z ON z.id = qq.quiz_id
            JOIN quiz_attempts qa ON qa.quiz_id = z.id
           WHERE qq.id = pq.quiz_question_id AND qa.student_id = ? AND qa.status <> 'in_progress'
             AND z.is_published AND z.end_at < now() - interval '1 minute'
             AND (z.results_released OR z.result_visibility = 'immediate')))
      AND NOT ${inOpenQuiz('pq')}
      AND NOT EXISTS (
        SELECT 1 FROM live_polls lp
         WHERE lp.course_id = pq.course_id AND lower(btrim(lp.prompt)) = lower(btrim(pq.prompt))
           AND lp.revealed_at IS NULL AND lp.closes_at > now())`,
    params: [studentId, studentId, studentId],
  };
}

/** When the student last got this question wrong in a class poll whose answer is out. */
export const MISSED_IN_CLASS = `(
  SELECT MAX(la.answered_at) FROM live_polls lp
    JOIN live_poll_answers la ON la.poll_id = lp.id AND la.student_id = ?
   WHERE lp.practice_question_id = pq.id AND la.option_key <> lp.correct_key
     AND (lp.revealed_at IS NOT NULL OR lp.closes_at <= now()))`;
