import { config } from '../config.js';
import { HttpError } from '../http.js';

export interface AiSource {
  document_id: string;
  title: string;
  chunk_index: number;
  score: number;
  snippet: string;
  /** The exact words of the note that the answer rests on. */
  quotes?: string[];
}

export interface TutorAnswer {
  answer: string;
  sources: AiSource[];
  grounded: boolean;
  provider: string;
  latency_ms: number;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  answer: string;
  explanation: string;
  /** The sentence of the notes that holds the answer, and where it is. */
  quote?: string;
  document_id?: string;
  title?: string;
}

async function callAi<T>(path: string, body: unknown, timeoutMs = 45_000): Promise<T> {
  // A computer without a graphics card needs more patience.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs * config.aiPatience);
  try {
    const res = await fetch(`${config.aiServiceUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ai-key': config.aiServiceKey },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (res.status === 429) throw new HttpError(409, 'The AI is working for another teacher right now. Try again in a minute.');
    if (!res.ok) {
      const text = await res.text();
      throw new HttpError(502, `AI service error (${res.status})`, text.slice(0, 500));
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(503, 'AI service is not available. Core academic features still work.');
  } finally {
    clearTimeout(timer);
  }
}

export async function aiHealth(): Promise<{ status: string; provider?: string; tutor_provider?: string } | null> {
  try {
    const res = await fetch(`${config.aiServiceUrl}/health`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    return (await res.json()) as { status: string; provider?: string };
  } catch {
    return null;
  }
}

export function indexDocument(payload: {
  document_id: string;
  course_id: number;
  title: string;
  text: string;
  content_type?: string;
}): Promise<{ chunks: number }> {
  return callAi('/ingest', payload);
}

export function deleteDocument(documentId: string): Promise<{ deleted: number }> {
  return callAi('/documents/delete', { document_id: documentId });
}

export function askTutor(payload: {
  question: string;
  course_id: number;
  course_title?: string;
  allowed_document_ids: string[];
  previous?: { question: string; answer: string } | null;
}): Promise<TutorAnswer> {
  // The local model may first finish the answer of somebody else.
  return callAi('/tutor/ask', payload, 70_000);
}

export interface Summary {
  points: Array<{ heading: string | null; text: string; quote: string; own_words: boolean }>;
  provider: string;
  /** Sections the note has, and how many of them were read. */
  sections: number;
  read: number;
}

export function summarize(payload: {
  text?: string;
  document_id?: string;
  allowed_document_ids?: string[];
}): Promise<Summary> {
  // Every section is written and checked by itself.
  return callAi('/summarize', payload, 150_000);
}

export function draftQuestions(payload: {
  course_id: number;
  allowed_document_ids: string[];
  topic?: string | null;
  count: number;
  known: string[];
}): Promise<{ questions: QuizQuestion[]; dropped: number; provider: string; covered: boolean }> {
  // Writing and checking five questions takes about half a minute, more when students ask at the same time.
  return callAi('/questions/draft', payload, 150_000);
}

export interface FeedbackPoint {
  kind: 'wrong' | 'missing' | 'right';
  work: string | null;
  note: string;
  title: string;
  comment: string;
}

/** Only the work itself is sent, without a name or a number, and only to the model on this computer. */
export function suggestComments(payload: { task: string; work: string; course_id: number; allowed_document_ids: string[] }): Promise<{ points: FeedbackPoint[]; available: boolean }> {
  return callAi('/feedback/suggest', payload, 120_000);
}

export function insights(payload: {
  course_title: string;
  attendance_rate: number;
  attendance_breakdown: Record<string, number>;
  assignment_stats: { total: number; submitted: number; graded: number; average_marks: number | null };
  weak_topics?: string[];
}): Promise<{ insights: string; provider: string }> {
  return callAi('/insights', payload);
}
