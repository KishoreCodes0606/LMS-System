import { ArrowUp, BookOpenText, Eye, EyeOff, Pause, Play, Square } from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { EASE, Reveal, RevealItem, Segmented } from '../components/motion';
import { ExchangeView, Question, type Exchange } from '../components/TutorAnswer';
import { Alert, Button, EmptyState, LoadingBlock, Select, Textarea, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { confirmAction } from '../lib/confirm';
import { relativeDue } from '../lib/format';
import { usePauseJumps, useShortcuts } from '../lib/shortcuts';

interface FocusSession {
  id: number;
  course_id: number | null;
  assignment_id: number | null;
  task_title: string;
  planned_minutes: number | null;
  active_seconds: number;
  started_at: string;
}

interface Work {
  id: number;
  title: string;
  code: string;
  course_id: number;
  due_at: string;
  submission_status: string | null;
  description: string | null;
}

const LOCAL = 'smartlearn.focus';
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const minutes = (seconds: number) => {
  const whole = Math.round(seconds / 60);
  return `${whole} ${whole === 1 ? 'minute' : 'minutes'}`;
};

export default function FocusPage() {
  const [params] = useSearchParams();
  const summary = useAsync(() => api.get<{ running: FocusSession | null }>('/focus/summary'), []);
  const work = useAsync(() => api.get<{ assignments: Work[] }>('/assignments'), []);
  const courses = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string }> }>('/courses'), []);
  const [session, setSession] = useState<FocusSession | null>(null);
  const [task, setTask] = useState<string | null>(params.get('assignment') ? `a${params.get('assignment')}` : params.get('course') ? `c${params.get('course')}` : null);
  const [length, setLength] = useState<'15' | '25' | '50' | 'none'>('25');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (summary.loading || work.loading || courses.loading) return <LoadingBlock label="Getting your work ready" />;
  const open = (work.data?.assignments ?? []).filter((row) => !row.submission_status);
  if (session) {
    return (
      <Room
        session={session}
        brief={work.data?.assignments.find((row) => row.id === session.assignment_id)?.description ?? null}
        onEnd={() => {
          setSession(null);
          summary.reload();
        }}
      />
    );
  }

  const running = summary.data?.running ?? null;
  const tasks = [
    ...open.map((row) => ({ id: `a${row.id}`, title: row.title, note: `${row.code}, ${relativeDue(row.due_at).toLowerCase()}` })),
    ...(courses.data?.courses ?? []).map((row) => ({ id: `c${row.id}`, title: `Read ${row.title}`, note: `${row.code} notes` })),
  ];
  const chosen = tasks.find((row) => row.id === task)?.id ?? tasks[0]?.id;

  async function start() {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const id = Number(chosen.slice(1));
      const result = await api.post<{ session: FocusSession }>('/focus', {
        ...(chosen.startsWith('a') ? { assignment_id: id } : { course_id: id }),
        planned_minutes: length === 'none' ? null : Number(length),
      });
      localStorage.removeItem(LOCAL);
      setSession(result.session);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-3xl font-semibold">Focus</h1>
      <p className="mt-0.5 text-muted">One task, its notes and the tutor, with everything else put away. Only you can see your study time.</p>
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {running ? (
        <div className="sheet mt-5 flex flex-wrap items-center justify-between gap-4 p-5">
          <p>
            <span className="font-medium">{running.task_title}</span>
            <span className="block text-sm text-muted">
              You have {minutes(running.active_seconds)} from {new Date(running.started_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.
            </span>
          </p>
          <span className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                void api
                  .patch(`/focus/${running.id}`, { active_seconds: running.active_seconds, end: true })
                  .then(summary.reload)
                  .catch((err: Error) => setError(err.message))
              }
            >
              Save and close
            </Button>
            <Button onClick={() => setSession(running)}>Continue</Button>
          </span>
        </div>
      ) : null}
      {tasks.length ? (
        <>
          <h2 className="mb-3 mt-7 text-lg font-semibold">What will you work on?</h2>
          <Reveal role="radiogroup" aria-label="Task" className="grid gap-3 sm:grid-cols-2">
            {tasks.map((row) => {
              const on = row.id === chosen;
              return (
                <RevealItem key={row.id}>
                  <button type="button" role="radio" aria-checked={on} onClick={() => setTask(row.id)} className={cn('h-full w-full rounded-2xl border p-4 text-left transition-colors', on ? 'border-action bg-blue-soft shadow-well' : 'border-line bg-raised shadow-lift hover:border-edge')}>
                    <span className="block font-medium leading-snug">{row.title}</span>
                    <span className="mt-1 block text-xs text-muted">{row.note}</span>
                  </button>
                </RevealItem>
              );
            })}
          </Reveal>
          <h2 className="mb-3 mt-7 text-lg font-semibold">For how long?</h2>
          <Segmented
            id="focus-length"
            label="Length"
            value={length}
            onChange={setLength}
            options={[
              { id: '15', label: '15 min' },
              { id: '25', label: '25 min' },
              { id: '50', label: '50 min' },
              { id: 'none', label: 'No timer' },
            ]}
          />
          <div className="mt-8">
            <Button className="min-h-13 px-10" onClick={() => void start()} loading={busy}>
              Start
            </Button>
          </div>
        </>
      ) : (
        <div className="sheet mt-5">
          <EmptyState title="Nothing to work on yet" description="Your courses and assignments appear here once you are enrolled." />
        </div>
      )}
    </div>
  );
}

/** The session itself: it covers the menu, dims the page and leaves one light on the task. */
function Room({ session, brief, onEnd }: { session: FocusSession; brief: string | null; onEnd: () => void }) {
  const navigate = useNavigate();
  const kept = Number(JSON.parse(localStorage.getItem(LOCAL) ?? 'null')?.[session.id] ?? 0);
  const [active, setActive] = useState(Math.max(session.active_seconds, kept));
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [offline, setOffline] = useState(false);
  const [saving, setSaving] = useState(false);
  const [side, setSide] = useState<'notes' | 'tutor'>('notes');
  const time = useRef(active);
  const planned = (session.planned_minutes ?? 0) * 60;
  const over = planned > 0 && active >= planned;
  const left = planned - active;
  usePauseJumps();

  // Count real time, not ticks: a slowed background tab still ends up right.
  useEffect(() => {
    if (paused) return;
    const base = time.current;
    const from = Date.now();
    const timer = window.setInterval(() => {
      time.current = base + Math.floor((Date.now() - from) / 1000);
      setActive(time.current);
      localStorage.setItem(LOCAL, JSON.stringify({ [session.id]: time.current }));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [paused, session.id]);

  const save = useCallback(
    async (end = false) => {
      try {
        await api.patch(`/focus/${session.id}`, { active_seconds: Math.min(14400, time.current), end });
        setOffline(false);
        return true;
      } catch {
        setOffline(true);
        return false;
      }
    },
    [session.id],
  );
  useEffect(() => {
    const timer = window.setInterval(() => void save(), 60_000);
    return () => {
      window.clearInterval(timer);
      void save();
    };
  }, [save]);
  useEffect(() => {
    if (paused) void save();
  }, [paused, save]);
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, []);

  async function end() {
    if (!(await confirmAction({ title: 'End this session?', body: `${minutes(time.current)} will be saved.`, action: 'End session' }))) return;
    setSaving(true);
    if (await save(true)) {
      localStorage.removeItem(LOCAL);
      onEnd();
      navigate('/insights');
    }
    setSaving(false);
  }

  useShortcuts([{ keys: 'p', label: 'Pause or continue', group: 'page', run: () => setPaused((now) => !now) }]);
  const announce = over ? `${session.planned_minutes} minutes done` : planned && left === 300 ? '5 minutes left' : '';

  return createPortal(
    <div className="fixed inset-0 z-[45] flex flex-col bg-desk" role="region" aria-label="Focus session">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: over ? 0 : 1 }} transition={{ duration: 0.8 }} className="pointer-events-none dark-room absolute inset-0" aria-hidden />
      <div className="lamp pointer-events-none absolute inset-0" aria-hidden />
      <header className="relative flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 sm:px-8 sm:py-5">
        <div className="min-w-0 flex-1 basis-60">
          <h1 className="truncate text-xl font-semibold tracking-tight">{session.task_title}</h1>
          <p className="text-sm text-ink" role="status">
            {offline ? 'Working offline. Your time is kept here and saved when you reconnect.' : over ? `${session.planned_minutes} minutes done. Stop here or keep going.` : paused ? 'Paused' : ''}
          </p>
        </div>
        {hidden ? null : (
          <p role="timer" aria-label={planned && !over ? `${Math.ceil(left / 60)} minutes left` : `${Math.floor(active / 60)} minutes`} className="text-4xl font-semibold tabular-nums tracking-tight">
            {planned && !over ? clock(left) : clock(active)}
          </p>
        )}
        <span className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setHidden(!hidden)} aria-label={hidden ? 'Show the timer' : 'Hide the timer'}>
            {hidden ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setPaused(!paused)}>
            {paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
            {paused ? 'Continue' : 'Pause'}
          </Button>
          <Button size="sm" onClick={() => void end()} loading={saving}>
            <Square size={14} aria-hidden />
            End
          </Button>
        </span>
        <p className="sr-only" role="status">{announce}</p>
        {planned ? (
          <span className="track block h-1.5 w-full overflow-hidden rounded-full" aria-hidden>
            <span className="block h-full origin-left rounded-full bg-linear-to-b from-[#ffe39a] to-[#f5a80b]" style={{ transform: `scaleX(${Math.min(1, active / planned)})`, transition: 'transform 1s linear' }} />
          </span>
        ) : null}
      </header>

      <div className="relative px-4 pb-2 sm:px-8 lg:hidden">
        <Segmented id="focus-side" label="Show" value={side} onChange={setSide} options={[{ id: 'notes', label: 'Notes' }, { id: 'tutor', label: 'Tutor' }]} />
      </div>
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE }} className="relative mx-auto grid min-h-0 w-full max-w-[92rem] flex-1 gap-5 px-4 pb-5 sm:px-8 lg:grid-cols-[1.35fr_1fr]">
        <Notes courseId={session.course_id} brief={brief} className={side === 'notes' ? '' : 'max-lg:hidden'} />
        <SideTutor courseId={session.course_id} className={side === 'tutor' ? '' : 'max-lg:hidden'} />
      </motion.div>
    </div>,
    document.body,
  );
}

function Notes({ courseId, brief, className }: { courseId: number | null; brief: string | null; className: string }) {
  const list = useAsync(() => (courseId ? api.get<{ resources: Array<{ id: number; title: string }> }>(`/resources?course_id=${courseId}`) : Promise.resolve({ resources: [] })), [courseId]);
  const [chosen, setChosen] = useState<number | null>(null);
  const resources = list.data?.resources ?? [];
  const current = chosen ?? resources[0]?.id ?? null;
  const text = useAsync(() => (current ? api.get<{ resource: { text_content: string | null } }>(`/resources/${current}`) : Promise.resolve(null)), [current]);
  return (
    <section className={cn('sheet flex min-h-0 flex-col shadow-float', className)} aria-label="Notes">
      {brief ? (
        <div className="border-b border-rule px-6 py-4">
          <h2 className="text-sm font-semibold">What to do</h2>
          <p className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap text-sm text-slate-700">{brief}</p>
        </div>
      ) : null}
      <div className="flex items-center gap-3 border-b border-rule px-6 py-3">
        <BookOpenText size={18} className="shrink-0 text-blue-mark" aria-hidden />
        {resources.length ? (
          <Select value={current ?? ''} onChange={(event) => setChosen(Number(event.target.value))} aria-label="Note">
            {resources.map((row) => (
              <option key={row.id} value={row.id}>
                {row.title}
              </option>
            ))}
          </Select>
        ) : (
          <p className="text-sm text-muted">{list.loading ? 'Opening the notes' : 'This course has no notes yet.'}</p>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-10" tabIndex={0} role="region" aria-label="Note text">
        {list.error || text.error ? <Alert>{list.error ?? text.error}</Alert> : null}
        {/* Notes break lines by hand; single breaks are joined so the text fills the page. */}
        {(text.data?.resource.text_content ?? '')
          .split(/\n\s*\n/)
          .filter(Boolean)
          .map((part, index) => {
            // "2. Bias and variance" on its own line is a heading of the note.
            const [first, ...rest] = part.trim().split('\n');
            const heading = rest.length > 0 && /^\d+\. [^.]{3,80}$/.test(first.trim());
            return (
              <div key={index} className="mx-auto mb-5 max-w-[42rem]">
                {heading ? <h3 className="mb-1.5 text-lg font-semibold">{first}</h3> : null}
                <p className="font-serif text-lg leading-[1.8]">{(heading ? rest.join('\n') : part).replace(/\n(?!\s*(?:[-*]|\d+\.))/g, ' ')}</p>
              </div>
            );
          })}
      </div>
    </section>
  );
}

function SideTutor({ courseId, className }: { courseId: number | null; className: string }) {
  const status = useAsync(() => api.get<{ available: boolean }>('/ai/status'), []);
  const [talk, setTalk] = useState<Exchange[]>([]);
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const off = status.data ? !status.data.available : Boolean(status.error);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [talk, pending]);

  async function ask() {
    const text = question.trim();
    if (!courseId || text.length < 3 || pending) return;
    setPending(text);
    setQuestion('');
    setError(null);
    try {
      const reply = await api.post<Omit<Exchange, 'id' | 'question'>>('/ai/tutor', { course_id: courseId, question: text });
      setTalk((all) => [...all, { ...reply, id: String(all.length), question: text }]);
    } catch (err) {
      setQuestion(text);
      setError((err as Error).message);
    } finally {
      setPending(null);
    }
  }

  return (
    <section className={cn('sheet flex min-h-0 flex-col shadow-float', className)} aria-label="Tutor">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
        {talk.length || pending ? null : (
          <p className="text-muted">{off ? 'The tutor is not running. Your notes and timer still work.' : 'Stuck on something? Ask here. Answers are quoted from your notes.'}</p>
        )}
        {talk.map((row) => (
          <ExchangeView key={row.id} exchange={row} label="Quoted from your notes" />
        ))}
        {pending ? <Question>{pending}</Question> : null}
        {error ? <Alert>{error}</Alert> : null}
        <div ref={end} />
      </div>
      <form
        className="flex items-end gap-2 border-t border-rule p-3"
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
      >
        <Textarea
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void ask();
            }
          }}
          rows={1}
          aria-label="Ask the tutor"
          placeholder="Ask about this course"
          disabled={off || !courseId}
          className="min-h-11! resize-none"
        />
        <Button type="submit" aria-label="Ask" disabled={off || question.trim().length < 3} loading={Boolean(pending)} className="[--side:#4a1fae] enabled:bg-violet-solid! enabled:bg-none!">
          <ArrowUp size={18} aria-hidden />
        </Button>
      </form>
    </section>
  );
}
