import { Check, ExternalLink, Plus, Radio, RotateCcw, Trash2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SPRING, Segmented } from '../components/motion';
import { DeepPanel, IconButton } from '../components/parts';
import { PollBars, type Poll } from '../components/PollBars';
import { Alert, Button, EmptyState, Field, Input, LoadingBlock, Select, Textarea, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { usePolling } from '../lib/usePolling';

export default function PulsePage() {
  const { user } = useAuth();
  return user?.role === 'student' ? <StudentPulse /> : <TeacherPulse />;
}

// ---- Student ---------------------------------------------------------------

function StudentPulse() {
  const live = usePolling(() => api.get<{ poll: Poll | null }>('/polls/live'), 3000, 'live');
  const poll = live.data?.poll ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    setPicked(null);
    setProblem(null);
  }, [poll?.id]);

  if (!live.data) return live.error ? <Alert>{live.error}</Alert> : <LoadingBlock label="Looking for a question" />;
  if (!poll) {
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="text-3xl font-semibold">Class question</h1>
        <div className="sheet mt-5">
          <EmptyState title="No question right now" description="When your teacher asks one, it appears here by itself." />
        </div>
      </div>
    );
  }

  const open = poll.status === 'open';
  const chosen = picked ?? poll.my_answer ?? null;
  const sent = chosen !== null && chosen === poll.my_answer;

  async function send() {
    if (!chosen || !poll) return;
    setSending(true);
    setProblem(null);
    try {
      await api.put(`/polls/${poll.id}/answer`, { option_key: chosen });
      live.refresh();
      // The next poll brings the saved answer back; until then show it as sent.
      poll.my_answer = chosen;
    } catch (err) {
      setProblem(`Not sent. ${(err as Error).message}`);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <DeepPanel className="aurora">
        <p className="text-sm text-on-deep">
          {poll.course_title}
          {open ? ', on now' : ', closed'}
        </p>
        <h1 className="mt-2 text-2xl font-semibold leading-snug tracking-tight sm:text-3xl">{poll.prompt}</h1>
      </DeepPanel>
      {poll.final ? (
        <section className="sheet mt-5 p-5 sm:p-6">
          <PollBars poll={poll} counts={poll.counts ?? {}} />
          <p className="mt-6 text-center font-medium" role="status">
            {!poll.has_answer
              ? 'Thank you for answering.'
              : !poll.my_answer
                ? 'You did not answer this one.'
                : poll.my_answer === poll.correct_key
                  ? 'You had it right.'
                  : 'Not this time. If it is an approved question, it comes back in your practice.'}
          </p>
          <p className="mt-3 text-center">
            <Link to="/practice" className="text-sm font-medium text-action underline-offset-4 hover:underline">
              Open practice
            </Link>
          </p>
        </section>
      ) : (
        <>
          <div role="radiogroup" aria-label="Answers" className="mt-5 space-y-3">
            {poll.options.map((option, index) => {
              const on = chosen === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!open}
                  onClick={() => setPicked(option.key)}
                  className={cn('btn flex min-h-16 w-full items-center gap-4 rounded-2xl px-5 py-3 text-left text-lg disabled:opacity-60', on ? 'btn-primary' : 'btn-plain')}
                >
                  <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl text-base font-semibold', on ? 'bg-white/20' : 'bg-slate-100 text-muted')} aria-hidden>
                    {on ? <Check size={18} strokeWidth={3} /> : String.fromCharCode(65 + index)}
                  </span>
                  {option.text}
                </button>
              );
            })}
          </div>
          {problem ? <div className="mt-4"><Alert tone="amber">{problem}</Alert></div> : null}
          <div className="mt-5">
            {open ? (
              <Button className="min-h-13 w-full" onClick={() => void send()} loading={sending} disabled={!chosen || sent}>
                {sent ? 'Sent' : poll.my_answer ? 'Change answer' : 'Send answer'}
              </Button>
            ) : (
              <p className="text-center font-medium">Closed. Look at the screen for the answer.</p>
            )}
          </div>
          <p className="mt-4 text-center text-sm text-muted" role="status">
            {live.lostSince ? 'Connection lost. Trying again.' : sent && open ? 'You can change it until the question closes.' : null}
          </p>
          <p className="mt-1 text-center text-xs text-muted">Your teacher and the screen see totals, not names.</p>
        </>
      )}
    </div>
  );
}

// ---- Teacher ---------------------------------------------------------------

interface ClassOption {
  course_id: number;
  section_id: number;
  label: string;
}

/** The classes this person may ask. An administrator may ask any class with a teacher. */
async function loadClasses(userId: number, role: string): Promise<ClassOption[]> {
  const { courses } = await api.get<{ courses: Array<{ id: number; title: string }> }>('/courses');
  const details = await Promise.all(courses.map((course) => api.get<{ teachers: Array<{ id: number; section_id: number; section_name: string }> }>(`/courses/${course.id}`)));
  return courses.flatMap((course, index) => {
    const sections = new Map(details[index].teachers.filter((row) => role !== 'teacher' || row.id === userId).map((row) => [row.section_id, row.section_name]));
    return [...sections].map(([section_id, name]) => ({ course_id: course.id, section_id, label: `${course.title}, section ${name}` }));
  });
}

interface Report {
  poll: Poll | null;
  counts: Record<string, number> | null;
  answered: number;
  enrolled: number;
}

function TeacherPulse() {
  const { user } = useAuth();
  const classes = useAsync(() => loadClasses(user!.id, user!.role), [user?.id]);
  const [chosen, setChosen] = useState<string | null>(null);
  const canAsk = user?.role !== 'hod';
  if (classes.loading) return <LoadingBlock label="Opening your classes" />;
  if (classes.error) return <Alert>{classes.error}</Alert>;
  const list = classes.data ?? [];
  const current = list.find((row) => `${row.course_id}-${row.section_id}` === chosen) ?? list[0];
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Class question</h1>
          <p className="mt-0.5 text-muted">Ask the room, watch the answers arrive, then show which one is right.</p>
        </div>
        {current ? (
          <Select value={`${current.course_id}-${current.section_id}`} onChange={(event) => setChosen(event.target.value)} aria-label="Class" className="sm:w-80">
            {list.map((row) => (
              <option key={`${row.course_id}-${row.section_id}`} value={`${row.course_id}-${row.section_id}`}>
                {row.label}
              </option>
            ))}
          </Select>
        ) : null}
      </div>
      {current ? (
        <ClassPulse key={`${current.course_id}-${current.section_id}`} course={current.course_id} section={current.section_id} canAsk={canAsk} />
      ) : (
        <div className="sheet mt-5">
          <EmptyState title="You have no classes assigned yet" description="The administrator assigns classes in academic setup." />
        </div>
      )}
    </div>
  );
}

function ClassPulse({ course, section, canAsk }: { course: number; section: number; canAsk: boolean }) {
  const query = `course_id=${course}&section_id=${section}`;
  const live = usePolling(() => api.get<Report>(`/polls/screen?${query}`), 1500, query);
  const past = useAsync(() => api.get<{ polls: Array<Poll & { answered: number; right_count: number | null }> }>(`/polls?${query}`), [query, live.data?.poll?.id, live.data?.poll?.status, live.data?.poll?.final]);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const report = live.data;
  const poll = report?.poll ?? null;
  // An old question does not come back on screen the next day.
  const recent = poll && Date.now() - new Date(poll.opened_at).getTime() < 60 * 60_000 ? poll : null;

  const earlier = (past.data?.polls ?? []).filter((row) => row.id !== recent?.id);

  async function act(path: string) {
    setProblem(null);
    try {
      await api.post(path);
      live.refresh();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  if (!report) return live.error ? <Alert>{live.error}</Alert> : <LoadingBlock />;
  return (
    <>
      {problem ? <div className="mt-4"><Alert>{problem}</Alert></div> : null}
      {recent && !asking ? (
        <section className="sheet mt-5 p-6 sm:p-8" aria-label="Question on now">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm text-muted">
                {recent.status === 'open' ? <Radio size={16} className="text-green-mark" aria-hidden /> : null}
                {recent.status === 'open' ? 'Open' : recent.final ? 'Answer shown' : 'Closed'}, {report.answered} of {report.enrolled} answered
              </p>
              <h2 className="mt-1.5 text-2xl font-semibold leading-snug tracking-tight">{recent.prompt}</h2>
            </div>
            <Button variant="secondary" onClick={() => window.open(`/pulse/screen?${query}`, 'smartlearn-screen')}>
              <ExternalLink size={17} aria-hidden />
              Open projector view
            </Button>
          </div>
          <div className="mt-6">
            {report.answered === 0 && recent.status === 'open' ? <p className="mb-4 text-center text-muted">Waiting for the first answer</p> : null}
            <PollBars poll={recent} counts={report.counts} />
          </div>
          {live.lostSince ? <p className="mt-4 text-center text-sm text-warning" role="status">Connection lost. Showing answers up to {live.lostSince.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.</p> : null}
          {canAsk ? (
            <div className="mt-7 flex flex-wrap justify-end gap-2">
              {recent.status === 'open' ? (
                <Button variant="secondary" onClick={() => void act(`/polls/${recent.id}/close`)}>
                  Close question
                </Button>
              ) : null}
              {!recent.final ? (
                <Button onClick={() => void act(`/polls/${recent.id}/reveal`)}>{recent.has_answer ? 'Show the answer' : 'Show the result'}</Button>
              ) : (
                <>
                  <Button variant="secondary" onClick={() => void act(`/polls/${recent.id}/again`)}>
                    <RotateCcw size={16} aria-hidden />
                    Ask again
                  </Button>
                  <Button onClick={() => setAsking(true)}>Ask another</Button>
                </>
              )}
            </div>
          ) : null}
        </section>
      ) : canAsk ? (
        <Ask
          course={course}
          section={section}
          onCancel={recent ? () => setAsking(false) : undefined}
          onAsked={() => {
            setAsking(false);
            live.refresh();
          }}
        />
      ) : null}

      {earlier.length ? (
        <>
          <h2 className="mb-3 mt-8 text-lg font-semibold">Asked before</h2>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {earlier.map((row) => (
              <li key={row.id} className="sheet p-4">
                <p className="line-clamp-2 font-medium leading-snug">{row.prompt}</p>
                <p className="mt-2 text-xs text-muted">
                  {formatDateTime(row.opened_at)}, {row.answered} answered{row.right_count === null || !row.answered ? '' : `, ${Math.round((row.right_count / row.answered) * 100)}% right`}
                </p>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

function Ask({ course, section, onAsked, onCancel }: { course: number; section: number; onAsked: () => void; onCancel?: () => void }) {
  const [mode, setMode] = useState<'approved' | 'own'>('approved');
  const approved = useAsync(() => api.get<{ questions: Array<{ id: number; prompt: string; options: Array<{ key: string; text: string }>; section_id: number | null }> }>(`/polls/questions?course_id=${course}`), [course]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [prompt, setPrompt] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [correct, setCorrect] = useState<number | null>(null);
  const [hide, setHide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = (approved.data?.questions ?? []).filter((row) => row.section_id === null || row.section_id === section);
  const filled = options.map((text) => text.trim());
  const ready = mode === 'approved' ? chosen !== null : prompt.trim().length >= 3 && filled.filter(Boolean).length >= 2 && (correct === null || Boolean(filled[correct]));

  async function start() {
    setBusy(true);
    setError(null);
    try {
      // Empty rows are dropped, so the right answer is found again by its place among the rest.
      const kept = filled.map((text, index) => ({ text, index })).filter((row) => row.text);
      const place = kept.findIndex((row) => row.index === correct);
      await api.post('/polls', {
        course_id: course,
        section_id: section,
        hide_bars: hide,
        ...(mode === 'approved' ? { practice_question_id: chosen } : { prompt: prompt.trim(), options: kept.map((row) => row.text), correct_index: place < 0 ? null : place }),
      });
      onAsked();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sheet mt-5 p-6" aria-label="Ask the class">
      <Segmented
        id="ask-mode"
        label="Where the question comes from"
        value={mode}
        onChange={setMode}
        options={[
          { id: 'approved', label: 'Approved questions', count: approved.data ? list.length : undefined },
          { id: 'own', label: 'Write one' },
        ]}
      />
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {mode === 'approved' ? (
        <>
          <p className="mt-4 text-sm text-muted">A student who gets one of these wrong sees it again in practice.</p>
          {approved.loading && !approved.data ? <LoadingBlock /> : null}
          {approved.data && !list.length ? <EmptyState title="No approved questions for this class" description="Approve some under Question drafts, or write one here." /> : null}
          <ul role="radiogroup" aria-label="Approved questions" className="mt-3 max-h-[26rem] space-y-2 overflow-y-auto p-1">
            {list.map((row) => {
              const on = row.id === chosen;
              return (
                <li key={row.id}>
                  <button type="button" role="radio" aria-checked={on} onClick={() => setChosen(row.id)} className={cn('w-full rounded-xl border p-4 text-left transition-colors', on ? 'border-action bg-blue-soft shadow-well' : 'border-line bg-raised shadow-lift hover:border-edge')}>
                    <span className="block font-medium leading-snug">{row.prompt}</span>
                    <span className="mt-1 block truncate text-xs text-muted">{row.options.map((option) => option.text).join(', ')}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="mt-4 space-y-4">
          <Field label="Question">
            <Textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={500} className="min-h-20!" />
          </Field>
          <fieldset>
            <legend className="mb-2 text-xs font-medium text-muted">Options. Mark the right one, or leave it open for an opinion.</legend>
            <ul className="space-y-2">
              {options.map((text, index) => (
                <li key={index} className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={correct === index}
                    aria-label={`Option ${index + 1} is the right answer`}
                    onClick={() => setCorrect(correct === index ? null : index)}
                    className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-lg text-sm font-semibold transition-colors', correct === index ? 'bg-green-solid text-white' : 'well text-muted hover:text-ink')}
                  >
                    {correct === index ? <Check size={18} strokeWidth={3} aria-hidden /> : String.fromCharCode(65 + index)}
                  </button>
                  <Input value={text} maxLength={200} aria-label={`Option ${index + 1}`} onChange={(event) => setOptions(options.map((old, at) => (at === index ? event.target.value : old)))} />
                  {options.length > 2 ? (
                    <IconButton
                      label={`Remove option ${index + 1}`}
                      icon={Trash2}
                      danger
                      onClick={() => {
                        setOptions(options.filter((_, at) => at !== index));
                        setCorrect(correct === index ? null : correct !== null && correct > index ? correct - 1 : correct);
                      }}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
            {options.length < 4 ? (
              <Button type="button" size="sm" variant="ghost" className="mt-2" onClick={() => setOptions([...options, ''])}>
                <Plus size={16} aria-hidden />
                Add an option
              </Button>
            ) : null}
          </fieldset>
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-rule pt-5">
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" checked={hide} onChange={(event) => setHide(event.target.checked)} className="h-5 w-5 accent-[var(--color-action-fill)]" />
          Hide the bars until I close the question
        </label>
        <span className="flex gap-2">
          {onCancel ? (
            <Button variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
          <motion.span whileTap={{ scale: 0.99 }} transition={SPRING}>
            <Button onClick={() => void start()} loading={busy} disabled={!ready}>
              <Radio size={17} aria-hidden />
              Ask the class
            </Button>
          </motion.span>
        </span>
      </div>
    </section>
  );
}
