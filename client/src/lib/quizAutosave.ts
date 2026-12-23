import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

export interface QuizDraft {
  answers: Record<number, string[]>;
  marked: number[];
}

export type SaveState = { status: 'saved'; at: Date } | { status: 'saving' } | { status: 'offline' } | { status: 'idle' };

const PREFIX = 'smartlearn.quiz-draft.';
const RETRY_MS = 4000;

/** Answers that have not reached the server yet, kept through a refresh or crash. */
export function readDraft(attemptId: number): QuizDraft | null {
  try {
    const raw = localStorage.getItem(PREFIX + attemptId);
    return raw ? (JSON.parse(raw) as QuizDraft) : null;
  } catch {
    return null;
  }
}

export function clearDraft(attemptId: number): void {
  localStorage.removeItem(PREFIX + attemptId);
}

const draftKeys = () => Object.keys(localStorage).filter((key) => key.startsWith(PREFIX));
export const hasUnsentAnswers = (): boolean => draftKeys().length > 0;
export const clearAllDrafts = (): void => draftKeys().forEach((key) => localStorage.removeItem(key));

/**
 * Saves a running attempt shortly after each change. Work counts as saved only after
 * the server confirms it; until then a copy stays on this device and is sent again.
 */
export function useQuizAutosave(attemptId: number | null, draft: QuizDraft) {
  const [state, setState] = useState<SaveState>({ status: 'idle' });
  const latest = useRef(draft);
  latest.current = draft;
  const confirmed = useRef<string | null>(null);
  const running = useRef<Promise<void> | null>(null);
  const snapshot = JSON.stringify(draft);

  const flush = useCallback(async (): Promise<void> => {
    // One request at a time, so an older save cannot overwrite a newer one.
    while (running.current) await running.current.catch(() => undefined);
    if (!attemptId) return;
    const sending = JSON.stringify(latest.current);
    if (sending === confirmed.current) return;
    setState({ status: 'saving' });
    const { answers, marked } = latest.current;
    const request = api
      .put(`/quiz-attempts/${attemptId}`, {
        answers: Object.entries(answers).map(([id, answer]) => ({ question_id: Number(id), answer })),
        marked_question_ids: marked,
      })
      .then(() => {
        confirmed.current = sending;
        if (JSON.stringify(latest.current) === sending) clearDraft(attemptId);
        setState({ status: 'saved', at: new Date() });
      });
    running.current = request;
    try {
      await request;
    } catch (err) {
      setState({ status: 'offline' });
      throw err;
    } finally {
      running.current = null;
    }
  }, [attemptId]);

  useEffect(() => {
    confirmed.current = null;
    setState({ status: 'idle' });
  }, [attemptId]);

  useEffect(() => {
    if (!attemptId || snapshot === confirmed.current) return;
    const current = JSON.parse(snapshot) as QuizDraft;
    if (!Object.keys(current.answers).length && !current.marked.length && confirmed.current === null) return;
    localStorage.setItem(PREFIX + attemptId, snapshot);
    const timer = window.setTimeout(() => void flush().catch(() => undefined), 700);
    return () => window.clearTimeout(timer);
  }, [attemptId, snapshot, flush]);

  useEffect(() => {
    if (state.status !== 'offline') return;
    const retry = () => void flush().catch(() => undefined);
    const timer = window.setTimeout(retry, RETRY_MS);
    window.addEventListener('online', retry);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', retry);
    };
  }, [state, flush]);

  return { state, flush };
}
