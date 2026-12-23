import { BookOpenText, MessageCircleQuestion, Quote } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { IconChip } from '../components/Tile';
import { Alert, Button, LoadingBlock, Select, Spinner, Textarea, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';

interface Course {
  id: number;
  code: string;
  title: string;
}

interface Source {
  document_id: string;
  title: string;
  chunk_index: number;
  snippet: string;
}

interface Exchange {
  id: string;
  question: string;
  answer: string;
  sources: Source[];
}

interface HistoryRow {
  id: number;
  course_id: number;
  question: string;
  answer: string;
  sources_json: string | null;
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
  const status = useAsync(() => api.get<{ available: boolean; llm_provider?: string }>('/ai/status'), []);
  const [chosen, setChosen] = useState<number | null>(null);
  const courseId = chosen ?? courses.data?.courses[0]?.id ?? null;
  const course = courses.data?.courses.find((row) => row.id === courseId);
  const materials = useAsync(
    () =>
      courseId
        ? api.get<{ resources: Array<{ id: number; title: string; status: string }> }>(`/resources?course_id=${courseId}`)
        : Promise.resolve({ resources: [] }),
    [courseId],
  );
  const history = useAsync(() => api.get<{ history: HistoryRow[] }>('/ai/tutor/history'), []);
  const [asked, setAsked] = useState<Array<Exchange & { courseId: number }>>([]);
  // A question typed on the Today page arrives here, ready to send.
  const carried = (useLocation().state as { question?: string } | null)?.question ?? '';
  const [question, setQuestion] = useState(carried);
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

  if (courses.loading) return <LoadingBlock label="Opening your courses" />;
  if (courses.error) return <Alert>{courses.error}</Alert>;

  const notes = (materials.data?.resources ?? []).filter((row) => row.status === 'indexed');
  const earlier: Exchange[] = (history.data?.history ?? [])
    .filter((row) => row.course_id === courseId)
    .slice(0, EARLIER_SHOWN)
    .reverse()
    .map((row) => ({ id: `old-${row.id}`, question: row.question, answer: row.answer, sources: parseSources(row.sources_json) }));
  const exchanges = [...earlier, ...asked.filter((row) => row.courseId === courseId)];
  const offline = status.data ? !status.data.available : Boolean(status.error);
  const quotesOnly = !offline && status.data?.llm_provider !== 'openai';

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-4 deep aurora rounded-3xl p-5 shadow-float sm:p-7">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <span className="glass grid h-12 w-12 shrink-0 place-items-center">
            <MessageCircleQuestion size={22} strokeWidth={1.75} aria-hidden />
          </span>
          <div>
            <h1 className="text-3xl font-semibold leading-tight">Tutor</h1>
            <p className="mt-1 text-sm text-[#c9d2f4]">
              {offline
                ? 'The tutor is not running right now. The rest of SmartLearn works as usual.'
                : quotesOnly
                  ? 'Answers are sentences quoted from your approved notes. No AI model writes them yet.'
                  : 'Answers come only from your approved notes and show where they were found.'}
            </p>
          </div>
        </div>
        <label className="w-full sm:w-72">
          <span className="mb-1 block text-xs text-[#c9d2f4]">Course</span>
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
                        className="sheet lift flex min-h-20 w-full items-center gap-4 p-4 text-left font-medium hover:border-violet-solid disabled:text-muted"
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
                {course ? `${course.title} has no notes the tutor can read yet.` : 'You have no courses yet.'} Ask your teacher to add some.
              </p>
            )}
          </div>
        ) : null}

        <div aria-live="polite" className="space-y-6">
          {exchanges.map((exchange) => (
            <ExchangeView
              key={exchange.id}
              exchange={exchange}
              label={quotesOnly ? 'Quoted from your notes, not a record' : 'AI draft, not a record'}
            />
          ))}
          {pending ? (
            <div className="space-y-3">
              <Question>{pending}</Question>
              <p className="flex items-center gap-3 text-muted">
                <Spinner className="text-violet-solid" /> Looking through your {course?.code} notes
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
            className="enabled:bg-violet-solid! enabled:hover:bg-violet-ink!"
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

function Question({ children }: { children: string }) {
  return <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-linear-to-b from-[#3f66ec] to-[#2147cf] px-5 py-3 font-medium text-white shadow-lift">{children}</p>;
}

function ExchangeView({ exchange, label }: { exchange: Exchange; label: string }) {
  const [open, setOpen] = useState<number | null>(null);

  if (!exchange.sources.length) {
    return (
      <article className="space-y-3">
        <Question>{exchange.question}</Question>
        <div className="max-w-[42rem] rounded-2xl bg-amber-soft p-5 text-amber-ink">
          <p className="font-semibold">Your notes do not cover this.</p>
          <p className="mt-1">Try the words your teacher uses for the topic, or ask your teacher to add notes on it.</p>
        </div>
      </article>
    );
  }

  return (
    <article className="space-y-3">
      <Question>{exchange.question}</Question>
      <div className="ai-draft max-w-[46rem] p-5 sm:p-6">
        <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-violet-soft px-3 py-1 text-xs font-medium text-violet-ink">
          <Quote size={14} strokeWidth={2} aria-hidden />
          {label}
        </p>
        <p className="whitespace-pre-wrap leading-[1.75]">
          <Cited text={exchange.answer} count={exchange.sources.length} onOpen={setOpen} />
        </p>
        <h3 className="mt-5 font-semibold">Where this came from</h3>
        <ol className="mt-2 space-y-2">
          {exchange.sources.map((source, index) => (
            <li key={`${source.document_id}-${source.chunk_index}`} className="overflow-hidden rounded-xl border border-rule bg-sheet">
              <button
                type="button"
                aria-expanded={open === index}
                onClick={() => setOpen(open === index ? null : index)}
                className={cn('flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50', open === index && 'font-medium')}
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-violet-solid text-xs font-semibold text-white">{index + 1}</span>
                {source.title}, part {source.chunk_index + 1}
              </button>
              {open === index ? <blockquote className="border-t border-rule px-4 py-3 font-serif text-sm leading-[1.75]">{source.snippet}…</blockquote> : null}
            </li>
          ))}
        </ol>
      </div>
    </article>
  );
}

/** Turns [1] style markers into buttons that open the quoted note. */
function Cited({ text, count, onOpen }: { text: string; count: number; onOpen: (index: number) => void }): ReactNode {
  return text.split(/(\[\d+\])/).map((part, index) => {
    const number = Number(/^\[(\d+)\]$/.exec(part)?.[1]);
    if (!number || number > count) return part;
    return (
      <button
        key={index}
        type="button"
        onClick={() => onOpen(number - 1)}
        aria-label={`Show source ${number}`}
        className="mx-0.5 inline-grid h-6 min-w-6 place-items-center rounded-md bg-violet-soft px-1 text-xs font-semibold text-violet-ink hover:bg-violet-solid hover:text-white"
      >
        {number}
      </button>
    );
  });
}
