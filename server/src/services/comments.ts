import { db } from '../db.js';
import { HttpError } from '../http.js';
import { withAi } from './aiLimit.js';
import { suggestComments, type FeedbackPoint } from './aiClient.js';

/** Comments on a student's text, compared with the notes that this student may read. Without a name, and never a mark. */
export async function commentsOn(input: { userId: number; task: string; work: string; least: number; courseId: number; sectionId: number }): Promise<FeedbackPoint[]> {
  if (input.work.trim().split(/\s+/).filter(Boolean).length < input.least) throw new HttpError(409, 'There is too little text to compare with the notes');
  const documents = await db.all<{ id: number }>(
    "SELECT id FROM resources WHERE course_id = ? AND status = 'indexed' AND audience <> 'faculty' AND (section_id IS NULL OR section_id = ?)",
    [input.courseId, input.sectionId],
  );
  if (!documents.length) throw new HttpError(409, 'This subject has no readable notes to compare with');
  const result = await withAi(input.userId, () => suggestComments({
    task: input.task.slice(0, 2000),
    work: input.work.slice(0, 12_000),
    course_id: input.courseId,
    allowed_document_ids: documents.map((row) => `resource-${row.id}`),
  }));
  if (!result.available) throw new HttpError(409, 'The AI model on this computer is not running');
  return result.points;
}
