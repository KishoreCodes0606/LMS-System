import { BookOpenText, MessageCircleQuestion } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { IconChip } from '../components/Tile';
import { ExchangeView, Question, type Exchange, type Source } from '../components/TutorAnswer';
import { Alert, Button, LoadingBlock, Select, Spinner, Textarea, useAsync } from '../components/ui';
import { api } from '../lib/api';

interface Course {
  id: number;
  code: string;
  title: string;
}

interface HistoryRow {
  id: number;
  course_id: number;
  question: string;
  answer: string;
  sources_json: string | null;
  provider: string;
}

const EARLIER_SHOWN = 5;

function parseSources(raw: string | null): Source[] {
  try {
    return JSON.parse(raw ?? '[]') as Source[];
  } catch {
    return [];
  }
}

export default function TutorPage() {
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const status = useAsync(() => api.get<{ available: boolean; tutor_provider?: string; tutor_loading?: boolean }>('/ai/status'), []);
  // A question typed on the Today page or in a course map arrives here, ready to send.
  const carriedOver = useLocation().state as { question?: string; courseId?: number } | null;
  const [chosen, setChosen] = useState<number | null>(carriedOver?.courseId ?? null);
  const courseId = chosen ?? courses.data?.courses[0]?.id ?? null;
  const course = courses.data?.courses.find((row) => row.id === courseId);
  // The page notices by itself when the model has started.
  const waiting = status.data?.tutor_loading;
  const recheck = status.reload;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(recheck, 8000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);
  const materials = useAsync(
    () =>
      courseId
        ? api.get<{ resources: Array<{ id: number; title: string; status: string }> }>(`/resources?course_id=${courseId}`)
        : Promise.resolve({ resources: [] }),
    [courseId],
  );
  const history = useAsync(() => api.get<{ history: HistoryRow[] }>('/ai/tutor/history'), []);
  const [asked, setAsked] = useState<Array<Exchange & { courseId: number }>>([]);
  const [question, setQuestion] = useState(carriedOver?.question ?? '');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (asked.length || pending) endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [asked, pending]);

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!courseId || trimmed.length < 3 || pending) return;
    setPending(trimmed);
    setError(null);
    try {
      const reply = await api.post<Omit<Exchange, 'id' | 'question'>>('/ai/tutor', { course_id: courseId, question: trimmed });
      setAsked((prev) => [...prev, { ...reply, id: `new-${prev.length}`, question: trimmed, courseId }]);
      setQuestion('');
    } catch (err) {
      // The question stays in the box, so nothing has to be typed again.
      setQuestion(trimmed);
      setError((err as Error).message);
    } finally {
      setPending(null);
    }
  }

  if (courses.loading) return <LoadingBlock label="Opening your subjects" />;
  if (courses.error) return <Alert>{courses.error}</Alert>;

  const notes = (materials.data?.resources ?? []).filter((row) => row.status === 'indexed');
  const earlier: Exchange[] = (history.data?.history ?? [])
    .filter((row) => row.course_id === courseId)
    .slice(0, EARLIER_SHOWN)
    .reverse()
    .map((row) => ({ id: `old-${row.id}`, question: row.question, answer: row.answer, sources: parseSources(row.sources_json), provider: row.provider }));
  const exchanges = [...earlier, ...asked.filter((row) => row.courseId === courseId)];
  const offline = status.data ? !status.data.available : Boolean(status.error);
  const starting = Boolean(status.data?.tutor_loading);
  const quotesOnly = !offline && status.data?.tutor_provider === 'quotes';

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-4 deep aurora rounded-3xl p-5 shadow-float sm:p-7">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <span className="glass grid h-12 w-12 shrink-0 place-items-center">
            <MessageCircleQuestion size={22} strokeWidth={1.75} aria-hidden />
          </span>
          <div>
            <h1 className="text-3xl font-semibold leading-tight">Tutor</h1>
            <p className="mt-1 text-sm text-on-deep">
              {offline
                ? 'The tutor is not running right now. The rest of SmartLearn works as usual.'
                : quotesOnly
                  ? starting
                    ? 'The AI model is starting, which can take two minutes. Until then, answers are quoted from your approved notes.'
                    : 'Answers are sentences quoted from your approved notes. The AI model is not running.'
                  : 'Explains in simple words, only from your approved notes, and marks the sentence each point rests on.'}
            </p>
          </div>
        </div>
        <label className="w-full sm:w-72">
          <span className="mb-1 block text-xs text-on-deep">Subject</span>
          <Select className="text-ink" value={courseId ?? ''} onChange={(event) => setChosen(Number(event.target.value))}>
            {(courses.data?.courses ?? []).map((row) => (
              <option key={row.id} value={row.id}>
                {row.code} {row.title}
              </option>
            ))}
          </Select>
        </label>
      </div>

      <div className="py-6">
        {exchanges.length === 0 && !pending ? (
          <div>
            <p className="text-2xl font-semibold">What would you like explained?</p>
            {notes.length ? (
              <>
                <p className="mt-1 text-muted">The tutor can read these notes for {course?.title}. Pick one to begin, or ask your own question.</p>
                <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                  {notes.slice(0, 4).map((note) => (
                    <li key={note.id}>
                      <button
                        type="button"
                        disabled={offline}
                        onClick={() => void ask(`Explain the main ideas in ${note.title}`)}
                        className="sheet lift flex min-h-20 w-full items-center gap-4 p-4 text-left font-medium hover:border-violet-mark disabled:text-muted"
                      >
                        <IconChip icon={BookOpenText} tone="violet" />
                        {note.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : materials.loading ? null : (
              <p className="mt-1 text-muted">
                {course ? `${course.title} has no notes the tutor can read yet.` : 'You have no subjects yet.'} Ask your teacher to add some.
              </p>
            )}
          </div>
        ) : null}

        <div aria-live="polite" className="space-y-6">
          {exchanges.map((exchange) => (
            <ExchangeView key={exchange.id} exchange={exchange} />
          ))}
          {pending ? (
            <div className="space-y-3">
              <Question>{pending}</Question>
              <p className="flex items-center gap-3 text-muted">
                <Spinner className="text-violet-mark" /> {quotesOnly ? `Looking through your ${course?.code} notes` : `Reading your ${course?.code} notes and checking every quote`}
              </p>
            </div>
          ) : null}
        </div>
        <div ref={endRef} />
      </div>

      <form
        className="sheet sticky bottom-20 space-y-2 p-3 shadow-[0_6px_24px_rgba(19,27,51,0.1)] lg:bottom-4"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
      >
        {error ? <Alert>{error}</Alert> : null}
        <div className="flex items-end gap-2">
          <Textarea
            aria-label="Your question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void ask(question);
              }
            }}
            rows={1}
            maxLength={1000}
            placeholder={course ? `Ask about ${course.title}` : ''}
            className="min-h-11! resize-none"
            disabled={!courseId || offline}
          />
          <Button
            type="submit"
            loading={Boolean(pending)}
            disabled={!courseId || offline || question.trim().length < 3}
            className="[--side:#4a1fae] enabled:bg-violet-solid! enabled:bg-none!"
          >
            Ask
          </Button>
        </div>
      </form>

      <p className="mt-3 text-xs text-muted">
        The tutor can be wrong, and it cannot see or change marks, attendance or submissions. Check the quoted note, or ask your teacher.
      </p>
    </div>
  );
}
