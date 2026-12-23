export type QuestionType = 'mcq' | 'multiple_select' | 'true_false' | 'short_answer';

export interface Gradable {
  type: QuestionType;
  correct_answers: string[];
  marks?: number;
  negative_marks?: number;
}

export function isAnswered(answer: string[]): boolean {
  return answer.some((value) => String(value).trim() !== '');
}

/** One rule for quizzes and practice. A written or empty answer is neither right nor wrong. */
export function gradeQuestion(question: Gradable, answer: string[]): { correct: boolean | null; marks: number } {
  if (question.type === 'short_answer') return { correct: null, marks: 0 };
  if (!isAnswered(answer)) return { correct: null, marks: 0 };
  const expected = (question.correct_answers ?? []).map(String);
  const given = answer.map(String);
  const correct =
    question.type === 'multiple_select'
      ? given.length === expected.length && expected.every((value) => given.includes(value))
      : given.length === 1 && expected.length === 1 && given[0] === expected[0];
  return {
    correct,
    marks: correct ? Number(question.marks ?? 0) : -Number(question.negative_marks ?? 0),
  };
}
