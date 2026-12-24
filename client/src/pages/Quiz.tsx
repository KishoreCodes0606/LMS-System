import { AskCorrection } from '../components/AskCorrection';
import { ArrowLeft, Check, Flag, ListChecks, Pencil, Plus, Sparkles, Timer, Trash2, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { confirmAction } from '../lib/confirm';
import { Avatar } from '../components/Avatar';
import { Gauge, Meter } from '../components/charts';
import { EASE, Reveal, RevealItem } from '../components/motion';
import { IconButton } from '../components/parts';
import { glow } from '../components/Tile';
import { Suggestions, type Point } from '../components/Suggestions';
import { Alert, Badge, Button, EmptyState, Field, Input, LoadingBlock, Modal, Select, Textarea, cn, useAsync } from '../components/ui';
import { useScope } from '../lib/scope';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { usePauseJumps } from '../lib/shortcuts';
import { formatDateTime, localInput } from '../lib/format';
import { ClassSelect, pickClass } from '../components/ClassSelect';
import { classKey, useMyClasses, type ClassInfo } from '../lib/classes';
import { clearDraft, readDraft, useQuizAutosave, type SaveState } from '../lib/quizAutosave';

type QuestionType = 'mcq' | 'multiple_select' | 'true_false' | 'short_answer';

interface Question {
  id: number;
  type: QuestionType;
  prompt: string;
  options: Array<{ key: string; text: string }>;
  correct_answers?: string[];
  marks: number;
  negative_marks: number;
  position: number;
}

interface Quiz {
  id: number;
  course_id: number;
  section_id: number;
  title: string;
  description: string | null;
  instructions: string | null;
  total_marks: number;
  passing_marks: number | null;
  start_at: string;
  end_at: string;
  duration_minutes: number;
  max_attempts: number;
  randomize: boolean;
  result_visibility: 'immediate' | 'after_release';
  is_published: boolean;
  results_released: boolean;
  code?: string;
  course_title?: string;
  section_name?: string;
  question_count?: number;
  teacher_name?: string;
}

interface Attempt {
  id: number;
  quiz_id: number;
  attempt_no: number;
  status: 'in_progress' | 'submitted' | 'evaluated';
  score: number | null;
  max_marks: number | null;
  started_at: string;
  submitted_at: string | null;
  expires_at: string;
  feedback?: string | null;
}

interface QuizDetail {
  quiz: Quiz & { can_start: boolean };
  questions: Question[];
  attempt: Attempt | null;
  attempt_count: number;
  saved_answers: Array<{ question_id: number; answer: string[]; awarded_marks?: number | null; feedback?: string | null; ai_helped?: boolean }>;
  marked_questions?: number[];
  server_time: string;
}

export default function QuizPage() {
  const { user } = useAuth();
  if (user?.role === 'student') return <StudentQuizzes />;
  return <StaffQuizzes />;
}

function statusOf(quiz: Quiz, attempt: Attempt | undefined): { label: string; tone: 'green' | 'amber' | 'red' | 'slate' | 'blue' } {
  const now = Date.now();
  if (now < new Date(quiz.start_at).getTime()) return { label: 'Upcoming', tone: 'slate' };
  if (now > new Date(quiz.end_at).getTime()) return { label: 'Expired', tone: 'red' };
  if (attempt?.status === 'in_progress') return { label: 'In progress', tone: 'amber' };
  if (attempt) return { label: 'Submitted', tone: 'blue' };
  return { label: 'Available', tone: 'green' };
}

// ---- Student ---------------------------------------------------------------

function SaveNote({ state }: { state: SaveState }) {
  if (state.status === 'offline') {
    return (
      <p role="alert" className="mt-3 text-xs font-medium text-danger">
        Not saved yet. Your answers are kept on this device and will be sent when the connection returns. Keep this page open.
      </p>
    );
  }
  return (
    <p className="mt-3 text-xs text-muted">
      {state.status === 'saving'
        ? 'Saving your answers'
        : state.status === 'saved'
          ? `Saved at ${state.at.toLocaleTimeString('en-IN')}`
          : 'Your answers save as you go. Refreshing does not reset the timer.'}
    </p>
  );
}

function StudentQuizzes() {
  const [openId, setOpenId] = useState<number | null>(null);
  const { data, loading, error, reload } = useAsync(
    () =>
      api.get<{ quizzes: Quiz[]; attempts: Attempt[] }>('/quizzes'),
    [],
  );

  if (loading) return <LoadingBlock />;
  if (error) return <Alert>{error}</Alert>;
  if (openId) return <StudentQuizRunner quizId={openId} onExit={() => { setOpenId(null); reload(); }} />;

  const quizzes = data?.quizzes ?? [];
  const attempts = data?.attempts ?? [];

  return (
    <div>
      <h1 className="text-3xl font-semibold">Quizzes</h1>
      <p className="mt-0.5 text-muted">Your answers save as you go, even if the connection drops.</p>
      {quizzes.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title="No quizzes yet" description="A quiz appears here once your teacher publishes it." />
        </div>
      ) : (
        <Reveal className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {quizzes.map((quiz) => {
            const attempt = attempts.find((row) => row.quiz_id === quiz.id);
            const status = statusOf(quiz, attempt);
            const active = status.label === 'Available' || status.label === 'In progress';
            const scored = attempt?.score !== null && attempt?.score !== undefined;
            return (
              <RevealItem key={quiz.id} className={cn('sheet flex flex-col p-5', active && 'glow')} style={active ? glow('violet') : undefined}>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs text-muted">
                    {quiz.code} {quiz.course_title}
                  </p>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </div>
                <h2 className="mt-1.5 text-xl font-semibold leading-snug tracking-tight">{quiz.title}</h2>
                <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted">
                  <span className="flex items-center gap-1.5">
                    <ListChecks size={15} aria-hidden />
                    {quiz.question_count ?? 0} questions
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Timer size={15} aria-hidden />
                    {quiz.duration_minutes} min
                  </span>
                  <span>{quiz.total_marks} marks</span>
                </p>
                <div className="mt-auto pt-6">
                  {scored ? (
                    <div className="mb-4">
                      <p className="flex items-baseline justify-between text-xs text-muted">
                        Your score
                        <span>
                          <span className="text-xl font-semibold tabular-nums text-ink">{attempt!.score}</span> / {attempt!.max_marks ?? quiz.total_marks}
                        </span>
                      </p>
                      <Meter percent={(Number(attempt!.score) / Number(attempt!.max_marks || quiz.total_marks || 1)) * 100} tone="violet" className="mt-1.5" />
                      <div className="-ml-2 mt-1">
                        <AskCorrection kind="quiz" of={attempt!.id} record={quiz.title} value={`${attempt!.score} of ${attempt!.max_marks ?? quiz.total_marks}`} />
                      </div>
                    </div>
                  ) : (
                    <p className="mb-3 text-xs text-muted">
                      {status.label === 'Upcoming' ? `Opens ${formatDateTime(quiz.start_at)}` : `Closes ${formatDateTime(quiz.end_at)}`}
                    </p>
                  )}
                  <Button className="w-full" variant={active ? 'primary' : 'secondary'} onClick={() => setOpenId(quiz.id)}>
                    {attempt?.status === 'in_progress' ? 'Continue' : attempt ? 'See your attempt' : 'Open quiz'}
                  </Button>
                </div>
              </RevealItem>
            );
          })}
        </Reveal>
      )}
    </div>
  );
}

function StudentQuizRunner({ quizId, onExit }: { quizId: number; onExit: () => void }) {
  const detail = useAsync(() => api.get<QuizDetail>(`/quizzes/${quizId}`), [quizId]);
  const [answers, setAnswers] = useState<Record<number, string[]>>({});
  const [marked, setMarked] = useState<number[]>([]);
  const [paletteFilter, setPaletteFilter] = useState<'all' | 'answered' | 'unanswered' | 'marked'>('all');
  const [current, setCurrent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const nextAutoSubmit = useRef(0);

  const quiz = detail.data?.quiz;
  const attempt = detail.data?.attempt ?? null;
  usePauseJumps(attempt?.status === 'in_progress');
  const { state: saveState, flush } = useQuizAutosave(
    attempt?.status === 'in_progress' ? attempt.id : null,
    useMemo(() => ({ answers, marked }), [answers, marked]),
  );
  const questions = useMemo(
    () => (quiz?.randomize ? detail.data?.questions ?? [] : [...(detail.data?.questions ?? [])].sort((a, b) => a.position - b.position)),
    [detail.data, quiz?.randomize],
  );

  useEffect(() => {
    if (!detail.data) return;
    const initial: Record<number, string[]> = {};
    detail.data.saved_answers.forEach((row) => {
      initial[row.question_id] = row.answer ?? [];
    });
    // Answers kept on this device never reached the server, so they are the newer ones.
    const running = detail.data.attempt?.status === 'in_progress' ? detail.data.attempt : null;
    const unsent = running ? readDraft(running.id) : null;
    setAnswers({ ...initial, ...unsent?.answers });
    setMarked(unsent?.marked ?? (detail.data.marked_questions ?? []).map(Number));
  }, [detail.data]);

  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') return;
    // The server clock decides, so a wrong device clock does not change the time left.
    const skew = new Date(detail.data!.server_time).getTime() - Date.now();
    const tick = () => {
      const remaining = Math.max(0, Math.floor((new Date(attempt.expires_at).getTime() - Date.now() - skew) / 1000));
      setSecondsLeft(remaining);
      // Without a connection the submission is tried again every few seconds.
      if (remaining === 0 && Date.now() >= nextAutoSubmit.current) {
        nextAutoSubmit.current = Date.now() + 5000;
        void submit(true);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt?.id, attempt?.expires_at, attempt?.status]);

  async function start() {
    setBusy(true);
    setProblem(null);
    try {
      await api.post(`/quizzes/${quizId}/attempts`, {});
      detail.reload();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(auto = false) {
    if (!attempt || busy) return;
    if (!auto) {
      const left = questions.length - answeredCount;
      const ok = await confirmAction({
        title: 'Submit your quiz?',
        body: left > 0 ? `${left} of ${questions.length} questions are not answered. You cannot change answers after this.` : 'You cannot change answers after this.',
        action: 'Submit quiz',
      });
      if (!ok) return;
    }
    setBusy(true);
    setProblem(null);
    try {
      // A manual submit waits until every answer is saved. At the end of the time the
      // server may already have closed the attempt; submitting then returns the result.
      await flush().catch((err: Error) => {
        if (!auto) throw err;
      });
      await api.post(`/quiz-attempts/${attempt.id}/submit`, {});
      clearDraft(attempt.id);
      detail.reload();
    } catch (err) {
      setProblem(`Not submitted yet. ${(err as Error).message} Your answers are kept on this device.`);
    } finally {
      setBusy(false);
    }
  }

  if (detail.loading) return <LoadingBlock />;
  if (detail.error) return <Alert>{detail.error}</Alert>;
  if (!quiz) return null;

  const back = (
    <button type="button" className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-sm text-muted transition hover:text-ink" onClick={onExit}>
      <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
      All quizzes
    </button>
  );

  if (!attempt) {
    return (
      <div className="mx-auto max-w-3xl">
        {back}
        {problem ? <Alert>{problem}</Alert> : null}
        <div className="deep aurora mt-2 rounded-3xl p-7 shadow-float sm:p-10">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">{quiz.title}</h1>
          {quiz.description ? <p className="mt-3 text-on-deep">{quiz.description}</p> : null}
          <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Questions', quiz.question_count ?? 0],
              ['Minutes', quiz.duration_minutes],
              ['Marks', quiz.total_marks],
              ['Attempts left', Math.max(0, quiz.max_attempts - (detail.data?.attempt_count ?? 0))],
            ].map(([label, value]) => (
              <div key={label} className="glass flex flex-col-reverse p-4">
                <dt className="text-xs text-on-deep-soft">{label}</dt>
                <dd className="text-3xl font-semibold tabular-nums tracking-tight">{value}</dd>
              </div>
            ))}
          </dl>
          {quiz.instructions ? <p className="mt-6 whitespace-pre-wrap leading-relaxed">{quiz.instructions}</p> : null}
          <p className="mt-6 text-sm text-on-deep">
            The timer starts when you begin and keeps running if you leave. Closes {formatDateTime(quiz.end_at)}.
          </p>
          <button
            type="button"
            onClick={() => void start()}
            disabled={!quiz.can_start || busy}
            className="mt-6 btn btn-white inline-flex min-h-12 items-center rounded-xl px-8 font-semibold disabled:bg-white/20 disabled:bg-none disabled:text-white"
          >
            {quiz.can_start ? 'Begin' : 'Not open right now'}
          </button>
        </div>
      </div>
    );
  }

  if (attempt.status !== 'in_progress') {
    const visible = quiz.results_released || quiz.result_visibility === 'immediate';
    const max = Number(attempt.max_marks || quiz.total_marks || 1);
    return (
      <div className="mx-auto max-w-3xl">
        {back}
        {problem ? <Alert>{problem}</Alert> : null}
        <div className="deep aurora mt-2 flex flex-wrap items-center gap-7 rounded-3xl p-7 shadow-float">
          {visible ? (
            <div className="rounded-3xl bg-sheet p-3 text-ink shadow-lift">
              <Gauge percent={Math.max(0, Math.round((Number(attempt.score ?? 0) / max) * 100))} tone="violet" size={150}>
                {attempt.score ?? 0} of {max}
              </Gauge>
            </div>
          ) : (
            <span className="grid h-20 w-20 place-items-center rounded-full bg-[#35c98f] text-[#04331f]">
              <Check size={38} strokeWidth={2.5} aria-hidden />
            </span>
          )}
          <div className="min-w-52 flex-1">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight">{quiz.title}</h1>
            <p className="mt-2 text-on-deep">
              Submitted {attempt.submitted_at ? formatDateTime(attempt.submitted_at) : ''}.
              {visible ? (attempt.status === 'submitted' ? ' Written answers are still being marked.' : '') : ' Your teacher will release the result.'}
            </p>
            {quiz.can_start ? (
              <Button variant="secondary" className="mt-4" onClick={() => void start()} loading={busy}>
                Start attempt {(detail.data?.attempt_count ?? 1) + 1} of {quiz.max_attempts}
              </Button>
            ) : null}
          </div>
        </div>
        {visible && attempt.feedback ? (
          <section className="sheet mt-5 p-5">
            <h2 className="font-semibold">From your teacher</h2>
            <p className="mt-1 whitespace-pre-wrap leading-relaxed">{attempt.feedback}</p>
          </section>
        ) : null}
        {visible ? (
          <ol className="mt-5 space-y-3">
            {questions.map((question, index) => {
              const given = answers[question.id] ?? [];
              const correct = question.correct_answers ?? [];
              const marked = detail.data?.saved_answers.find((row) => row.question_id === question.id);
              const ok = correct.length > 0 && given.length === correct.length && correct.every((value) => given.includes(value));
              const say = (keys: string[]) => keys.map((key) => question.options?.find((option) => option.key === key)?.text ?? (key === 'true' ? 'True' : key === 'false' ? 'False' : key)).join(', ');
              return (
                <li key={question.id} className="sheet flex gap-4 p-5">
                  <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full', !correct.length ? 'bg-slate-100 text-muted' : ok ? 'bg-green-soft text-green-ink' : 'bg-red-soft text-red-ink')}>
                    {!correct.length ? index + 1 : ok ? <Check size={16} strokeWidth={2.5} aria-label="Right" /> : <X size={16} strokeWidth={2.5} aria-label="Wrong" />}
                  </span>
                  <div className="min-w-0">
                    <p className="font-medium leading-snug">{question.prompt}</p>
                    <p className="mt-1.5 text-sm text-muted">You answered: {say(given) || 'nothing'}</p>
                    {correct.length && !ok ? <p className="text-sm font-medium text-green-ink">Right answer: {say(correct)}</p> : null}
                    {question.type === 'short_answer' && marked?.awarded_marks != null ? (
                      <p className="mt-1.5 text-sm font-medium tabular-nums">
                        {marked.awarded_marks} of {question.marks} {Number(question.marks) === 1 ? 'mark' : 'marks'}
                      </p>
                    ) : null}
                    {marked?.feedback ? (
                      <div className="mt-2 border-l-2 border-rule pl-3 text-sm">
                        <p className="whitespace-pre-wrap leading-relaxed">{marked.feedback}</p>
                        {marked.ai_helped ? <p className="mt-1 text-xs text-muted">Written with help from AI and checked by your teacher. The mark is your teacher's own.</p> : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        ) : null}
      </div>
    );
  }

  const question = questions[current];
  const answeredCount = questions.filter((item) => (answers[item.id] ?? []).some((value) => value.trim() !== '')).length;
  const remaining = secondsLeft ?? 0;
  const isMarked = question ? marked.includes(question.id) : false;
  const paletteQuestions = questions.filter((item) => {
    const answered = (answers[item.id] ?? []).some((value) => value.trim() !== '');
    if (paletteFilter === 'answered') return answered;
    if (paletteFilter === 'unanswered') return !answered;
    if (paletteFilter === 'marked') return marked.includes(item.id);
    return true;
  });

  function setAnswer(questionId: number, value: string[], multi: boolean) {
    setAnswers((prev) => {
      if (multi) {
        const currentValue = prev[questionId] ?? [];
        return {
          ...prev,
          [questionId]: currentValue.includes(value[0])
            ? currentValue.filter((item) => item !== value[0])
            : [...currentValue, value[0]],
        };
      }
      return { ...prev, [questionId]: value };
    });
  }

  const multi = question?.type === 'multiple_select';
  const options = question?.type === 'true_false' ? [{ key: 'true', text: 'True' }, { key: 'false', text: 'False' }] : (question?.options ?? []);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="sheet sticky top-16 z-10 flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold">{quiz.title}</h1>
        <p className="text-sm text-muted">
          {answeredCount} of {questions.length} answered
        </p>
        <p
          role="timer"
          aria-label={`${Math.ceil(remaining / 60)} minutes left`}
          className={cn('flex items-center gap-2 rounded-lg px-3 py-1.5 text-lg font-semibold tabular-nums', remaining <= 60 ? 'bg-red-soft text-red-ink' : 'bg-violet-soft text-violet-ink')}
        >
          <Timer size={18} aria-hidden />
          {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
        </p>
        <Meter percent={(answeredCount / Math.max(1, questions.length)) * 100} tone="violet" className="w-full h-1" />
      </div>
      {problem ? <div className="mt-4"><Alert>{problem}</Alert></div> : null}

      {!question ? (
        <EmptyState title="This quiz has no questions" />
      ) : (
        <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <motion.section key={question.id} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.28, ease: EASE }} className="sheet p-6 sm:p-8" aria-label={`Question ${current + 1}`}>
            <div className="flex items-center justify-between gap-3 text-sm text-muted">
              <span>
                Question {current + 1} of {questions.length}, {question.marks} {Number(question.marks) === 1 ? 'mark' : 'marks'}
              </span>
              <button
                type="button"
                aria-pressed={isMarked}
                onClick={() => setMarked((prev) => (prev.includes(question.id) ? prev.filter((id) => id !== question.id) : [...prev, question.id]))}
                className={cn('flex min-h-10 items-center gap-2 rounded-lg px-3 transition', isMarked ? 'bg-amber-soft font-medium text-amber-ink' : 'hover:bg-slate-100')}
              >
                <Flag size={15} fill={isMarked ? 'currentColor' : 'none'} aria-hidden />
                {isMarked ? 'Marked for review' : 'Mark for review'}
              </button>
            </div>
            <h2 className="mt-4 text-2xl font-semibold leading-snug tracking-tight">{question.prompt}</h2>
            {multi ? <p className="mt-1 text-sm text-muted">Choose every answer that applies.</p> : null}
            <div className="mt-6 space-y-3">
              {question.type === 'short_answer' ? (
                <Textarea rows={6} value={(answers[question.id] ?? [''])[0] ?? ''} onChange={(event) => setAnswer(question.id, [event.target.value], false)} aria-label="Your answer" />
              ) : (
                options.map((option, index) => {
                  const selected = (answers[question.id] ?? []).includes(option.key);
                  return (
                    <label
                      key={option.key}
                      className={cn(
                        'flex min-h-14 cursor-pointer items-center gap-4 rounded-xl border px-4 py-3 transition active:scale-[0.99] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action',
                        selected ? 'border-violet-mark bg-violet-soft shadow-[0_6px_18px_-10px_rgb(122_77_240/0.7)]' : 'border-ink/10 hover:border-edge hover:bg-slate-50',
                      )}
                    >
                      <input type={multi ? 'checkbox' : 'radio'} name={`q-${question.id}`} checked={selected} onChange={() => setAnswer(question.id, [option.key], multi)} className="sr-only" />
                      <span className={cn('grid h-8 w-8 shrink-0 place-items-center text-sm font-semibold transition', multi ? 'rounded-lg' : 'rounded-full', selected ? 'bg-violet-solid text-white' : 'bg-slate-100 text-muted')} aria-hidden>
                        {selected ? <Check size={16} strokeWidth={3} /> : String.fromCharCode(65 + index)}
                      </span>
                      <span className={cn(selected && 'font-medium')}>{option.text}</span>
                    </label>
                  );
                })
              )}
            </div>
            <SaveNote state={saveState} />
            <div className="mt-6 flex justify-between gap-2 border-t border-rule pt-5">
              <Button variant="secondary" onClick={() => setCurrent((n) => Math.max(0, n - 1))} disabled={current === 0}>
                Previous
              </Button>
              {current < questions.length - 1 ? (
                <Button onClick={() => setCurrent((n) => n + 1)}>Next</Button>
              ) : (
                <Button onClick={() => void submit()} loading={busy}>
                  Submit quiz
                </Button>
              )}
            </div>
          </motion.section>

          <nav aria-label="Questions" className="sheet p-5 lg:sticky lg:top-40">
            <Select value={paletteFilter} onChange={(event) => setPaletteFilter(event.target.value as typeof paletteFilter)} aria-label="Show questions">
              <option value="all">All questions</option>
              <option value="answered">Answered</option>
              <option value="unanswered">Not answered</option>
              <option value="marked">Marked for review</option>
            </Select>
            <div className="mt-4 grid grid-cols-8 gap-2 lg:grid-cols-5">
              {paletteQuestions.map((item) => {
                const index = questions.indexOf(item);
                const done = (answers[item.id] ?? []).some((value) => value.trim() !== '');
                const review = marked.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCurrent(index)}
                    aria-current={index === current ? 'step' : undefined}
                    aria-label={`Question ${index + 1}, ${done ? 'answered' : 'not answered'}${review ? ', marked for review' : ''}`}
                    className={cn('relative grid h-10 place-items-center rounded-lg text-sm font-medium tabular-nums transition', done ? 'bg-violet-solid text-white' : 'bg-slate-100 text-muted hover:bg-slate-200', index === current && 'ring-2 ring-ink ring-offset-2')}
                  >
                    {index + 1}
                    {review ? <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-amber-solid" aria-hidden /> : null}
                  </button>
                );
              })}
            </div>
            <Button variant="secondary" className="mt-5 w-full" onClick={() => void submit()} loading={busy}>
              Submit quiz
            </Button>
          </nav>
        </div>
      )}
    </div>
  );
}

// ---- Staff -----------------------------------------------------------------

function StaffQuizzes() {
  const mine = useMyClasses();
  const scope = useScope();
  const [count, setCount] = useState(60);
  const [courseId, setCourseId] = useState<number | ''>('');
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [fresh, setFresh] = useState(false);
  const courses = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string; department_id: number; semester_number: number }> }>('/courses'), []);
  const quizzes = useAsync(() => api.get<{ quizzes: Quiz[] }>('/quizzes'), []);
  const markable = mine.classes.filter((row) => row.can_mark && !row.correcting);
  const canManage = markable.length > 0;

  if (selected) {
    return (
      <QuizManager
        quizId={selected}
        canManage={mine.canMark((quizzes.data?.quizzes ?? []).find((row) => row.id === selected) ?? { course_id: 0, section_id: 0 })}
        fresh={fresh}
        onBack={() => {
          setSelected(null);
          quizzes.reload();
        }}
      />
    );
  }

  const rows = (scope.ready ? (quizzes.data?.quizzes ?? []) : []).filter((quiz) => scope.has(quiz.section_id) && (!courseId || quiz.course_id === courseId));
  const shown = rows.slice(0, count);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Quizzes</h1>
          <p className="mt-0.5 text-muted">Students see a quiz once you publish it.</p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Select value={courseId} onChange={(event) => setCourseId(Number(event.target.value) || '')} aria-label="Subject" className="min-w-0 flex-1 sm:w-56">
            <option value="">All subjects</option>
            {(courses.data?.courses ?? []).filter(scope.hasSubject).map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </Select>
          {canManage ? (
            <Button onClick={() => setCreating(true)}>
              <Plus size={18} aria-hidden />
              New quiz
            </Button>
          ) : null}
        </div>
      </div>
      {scope.bar}
      {quizzes.loading ? <LoadingBlock /> : null}
      {quizzes.error ? <Alert>{quizzes.error}</Alert> : null}
      {quizzes.data && rows.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title="No quizzes here" description={canManage ? 'Create one, add questions, then publish it.' : 'No quiz has been created for these subjects.'} />
        </div>
      ) : null}
      <Reveal className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((quiz) => {
          const now = Date.now();
          const live = quiz.is_published && now >= Date.parse(quiz.start_at) && now <= Date.parse(quiz.end_at);
          return (
            <RevealItem key={quiz.id}>
              <button type="button" onClick={() => { setFresh(false); setSelected(quiz.id); }} className={cn('sheet lift flex h-full w-full flex-col p-5 text-left', live && 'glow')} style={live ? glow('violet') : undefined}>
                <span className="flex w-full items-start justify-between gap-3">
                  <span className="text-xs text-muted">
                    {quiz.code}, section {quiz.section_name}
                  </span>
                  <Badge tone={!quiz.is_published ? 'slate' : live ? 'green' : now < Date.parse(quiz.start_at) ? 'blue' : 'amber'}>
                    {!quiz.is_published ? 'Draft' : live ? 'Open now' : now < Date.parse(quiz.start_at) ? 'Scheduled' : 'Closed'}
                  </Badge>
                </span>
                <span className="mt-1.5 text-lg font-semibold leading-snug">{quiz.title}</span>
                <span className="mt-auto pt-6 text-sm text-muted">
                  {quiz.question_count ?? 0} questions, {quiz.total_marks} marks, {quiz.duration_minutes} min
                  <span className="block text-xs">
                    {formatDateTime(quiz.start_at)} to {formatDateTime(quiz.end_at)}
                  </span>
                  {quiz.results_released ? <span className="mt-1 block text-xs font-medium text-green-ink">Results released</span> : null}
                </span>
              </button>
            </RevealItem>
          );
        })}
      </Reveal>
      {rows.length > count ? (
        <p className="mt-6 text-center">
          <Button variant="secondary" onClick={() => setCount(count + 60)}>
            Show more, {rows.length - count} left
          </Button>
        </p>
      ) : null}

      {creating ? (
        <QuizModal
          onClose={() => setCreating(false)}
          classes={markable}
          onSaved={(id) => {
            setCreating(false);
            setFresh(true);
            setSelected(id);
          }}
        />
      ) : null}
    </div>
  );
}

/** The settings of a quiz, new or existing. The class of a quiz never changes. */
function QuizModal({ classes = [], quiz, onClose, onSaved }: { classes?: ClassInfo[]; quiz?: Quiz; onClose: () => void; onSaved: (id: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      title: form.get('title'),
      description: form.get('description'),
      instructions: form.get('instructions'),
      start_at: new Date(String(form.get('start_at'))).toISOString(),
      end_at: new Date(String(form.get('end_at'))).toISOString(),
      duration_minutes: Number(form.get('duration_minutes')),
      max_attempts: Number(form.get('max_attempts')),
      randomize: form.get('randomize') === 'on',
      result_visibility: form.get('result_visibility'),
      passing_marks: form.get('passing_marks') ? Number(form.get('passing_marks')) : null,
    };
    setBusy(true);
    setError(null);
    try {
      if (quiz) {
        await api.put(`/quizzes/${quiz.id}`, body);
        onSaved(quiz.id);
      } else {
        onSaved((await api.post<{ id: number }>('/quizzes', { ...body, ...pickClass(form.get('class')) })).id);
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={quiz ? 'Quiz settings' : 'New quiz'} width="max-w-xl">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Title"><Input name="title" required minLength={2} defaultValue={quiz?.title} /></Field>
        {quiz ? null : (
          <Field label="Class">
            <ClassSelect name="class" classes={classes} defaultValue={classes.length === 1 ? classKey(classes[0]) : ''} required />
          </Field>
        )}
        <Field label="Description"><Input name="description" defaultValue={quiz?.description ?? ''} /></Field>
        <Field label="Instructions"><Textarea name="instructions" rows={2} defaultValue={quiz?.instructions ?? ''} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Opens"><Input name="start_at" type="datetime-local" required defaultValue={quiz ? localInput(quiz.start_at) : undefined} /></Field>
          <Field label="Closes"><Input name="end_at" type="datetime-local" required defaultValue={quiz ? localInput(quiz.end_at) : undefined} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Duration (min)"><Input name="duration_minutes" type="number" min={1} max={300} defaultValue={quiz?.duration_minutes ?? 30} /></Field>
          <Field label="Attempts"><Input name="max_attempts" type="number" min={1} max={5} defaultValue={quiz?.max_attempts ?? 1} /></Field>
          <Field label="Passing marks"><Input name="passing_marks" type="number" min={0} defaultValue={quiz?.passing_marks ?? ''} /></Field>
        </div>
        <Field label="When students see their score">
          <Select name="result_visibility" defaultValue={quiz?.result_visibility ?? 'after_release'}>
            <option value="after_release">After the teacher releases results</option>
            <option value="immediate">At once</option>
          </Select>
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" name="randomize" className="h-4 w-4" defaultChecked={quiz?.randomize} /> Shuffle questions for each student
        </label>
        {quiz ? <p className="text-xs text-muted">A student who is taking the quiz now keeps the time they started with.</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>{quiz ? 'Save settings' : 'Create draft'}</Button>
        </div>
      </form>
    </Modal>
  );
}

const TYPE_NAME: Record<QuestionType, string> = {
  mcq: 'One answer',
  multiple_select: 'Several answers',
  true_false: 'True or false',
  short_answer: 'Written answer',
};

function QuizManager({ quizId, canManage: known, fresh, onBack }: { quizId: number; canManage: boolean; fresh: boolean; onBack: () => void }) {
  // A quiz that was just created is always the own one.
  const canManage = known || fresh;
  const detail = useAsync(() => api.get<QuizDetail>(`/quizzes/${quizId}`), [quizId]);
  const attempts = useAsync(
    () => (canManage ? api.get<{ attempts: Array<Attempt & { full_name: string; institutional_id: string }>; not_attempted: Array<{ id: number; full_name: string; institutional_id: string }>; stats: { participants: number; average: number | null; highest: number | null; lowest: number | null; total_students: number } }>(`/quizzes/${quizId}/attempts`) : Promise.resolve(null)),
    [quizId, canManage],
  );
  const analytics = useAsync(() => api.get<{ questions: Array<{ id: number; answered: number; correct: number }> }>(`/quizzes/${quizId}/analytics`), [quizId]);
  const [questionOpen, setQuestionOpen] = useState<Question | 'new' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState<number | null>(null);

  const quiz = detail.data?.quiz;

  async function togglePublish(publish: boolean) {
    setProblem(null);
    try {
      await api.put(`/quizzes/${quizId}`, { is_published: publish });
      setMessage(publish ? 'Quiz published. Eligible students can see it.' : 'Quiz moved back to draft.');
      detail.reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  async function release() {
    if (!(await confirmAction({ title: 'Release results?', body: 'Every student sees their score and the right answers.', action: 'Release results' }))) return;
    setProblem(null);
    try {
      await api.put(`/quizzes/${quizId}`, { results_released: true });
      setMessage('Results released.');
      detail.reload();
      attempts.reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  async function removeQuiz() {
    if (!(await confirmAction({ title: 'Delete this quiz?', body: 'Its questions go too. This cannot be undone.', action: 'Delete', danger: true }))) return;
    try {
      await api.del(`/quizzes/${quizId}`);
      onBack();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  async function removeQuestion(id: number) {
    if (!(await confirmAction({ title: 'Remove this question?', action: 'Remove', danger: true }))) return;
    try {
      await api.del(`/quiz-questions/${id}`);
      detail.reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  if (detail.loading) return <LoadingBlock />;
  if (detail.error) return <Alert>{detail.error}</Alert>;
  if (!quiz) return null;

  const stats = attempts.data?.stats;
  const list = attempts.data?.attempts ?? [];
  const missing = attempts.data?.not_attempted ?? [];
  const questions = detail.data?.questions ?? [];
  const max = Number(quiz.total_marks) || 1;
  const byQuestion = new Map((analytics.data?.questions ?? []).map((row) => [row.id, row]));
  const answeredByStudents = list.length > 0;

  return (
    <div>
      <button type="button" className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-sm text-muted transition hover:text-ink" onClick={onBack}>
        <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
        All quizzes
      </button>
      <div className="deep rounded-3xl p-6 shadow-float sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <p className="text-sm text-on-deep">
              {quiz.code}, section {quiz.section_name}, {quiz.is_published ? 'published' : 'draft'}
            </p>
            <h1 className="mt-1.5 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{quiz.title}</h1>
            <p className="mt-2 text-sm text-on-deep">
              {formatDateTime(quiz.start_at)} to {formatDateTime(quiz.end_at)}, {quiz.duration_minutes} minutes, {quiz.total_marks} marks
            </p>
          </div>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setSettingsOpen(true)}>
                <Pencil size={16} aria-hidden />
                Settings
              </Button>
              {answeredByStudents ? null : (
                <Button variant="secondary" onClick={() => void removeQuiz()}>
                  <Trash2 size={16} aria-hidden />
                  Delete
                </Button>
              )}
              <Button variant="secondary" onClick={() => void togglePublish(!quiz.is_published)}>
                {quiz.is_published ? 'Unpublish' : 'Publish'}
              </Button>
              {quiz.results_released ? null : (
                <Button variant="secondary" onClick={() => void release()} disabled={!answeredByStudents}>
                  Release results
                </Button>
              )}
            </div>
          ) : null}
        </div>
        {stats ? (
          <dl className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ['Taken by', `${stats.participants} of ${stats.total_students}`],
              ['Average', stats.average === null ? '–' : `${Math.round((stats.average / max) * 100)}%`],
              ['Highest', stats.highest ?? '–'],
              ['Lowest', stats.lowest ?? '–'],
            ].map(([label, value]) => (
              <div key={label} className="glass flex flex-col-reverse p-4">
                <dt className="text-xs text-on-deep-soft">{label}</dt>
                <dd className="text-2xl font-semibold tabular-nums tracking-tight">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      <div className="mt-4 space-y-2">
        {problem ? <Alert>{problem}</Alert> : null}
        {message ? <Alert tone="green">{message}</Alert> : null}
      </div>

      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[1.3fr_1fr]">
        <section aria-label="Questions">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Questions</h2>
            {canManage && !answeredByStudents ? (
              <Button size="sm" onClick={() => setQuestionOpen('new')}>
                <Plus size={16} aria-hidden />
                Add question
              </Button>
            ) : null}
          </div>
          {questions.length === 0 ? (
            <div className="sheet">
              <EmptyState title="No questions yet" description="Add at least one before you publish." />
            </div>
          ) : (
            <Reveal className="space-y-3">
              {questions.map((question, index) => {
                const result = byQuestion.get(question.id);
                const right = result && Number(result.answered) ? Math.round((Number(result.correct) / Number(result.answered)) * 100) : null;
                return (
                  <RevealItem key={question.id} className="sheet flex gap-4 p-5">
                    <span className="text-lg font-semibold tabular-nums text-muted">{index + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium leading-snug">{question.prompt}</p>
                      <p className="mt-1 text-xs text-muted">
                        {TYPE_NAME[question.type]}, {question.marks} {Number(question.marks) === 1 ? 'mark' : 'marks'}
                        {Number(question.negative_marks) ? `, minus ${question.negative_marks} if wrong` : ''}
                      </p>
                      {right !== null && question.type !== 'short_answer' ? (
                        <div className="mt-3">
                          <Meter percent={right} tone={right < 40 ? 'orange' : 'green'} className="h-1.5" />
                          <p className={cn('mt-1.5 text-xs', right < 40 ? 'font-medium text-orange-ink' : 'text-muted')}>
                            {right}% of {result!.answered} got this right{right < 40 ? '. Worth going over in class' : ''}
                          </p>
                        </div>
                      ) : null}
                    </div>
                    {canManage && !answeredByStudents ? (
                      <span className="flex">
                        <IconButton label={`Edit question ${index + 1}`} icon={Pencil} onClick={() => setQuestionOpen(question)} />
                        <IconButton label={`Remove question ${index + 1}`} icon={Trash2} danger onClick={() => void removeQuestion(question.id)} />
                      </span>
                    ) : null}
                  </RevealItem>
                );
              })}
            </Reveal>
          )}
        </section>

        {canManage ? (
          <section aria-label="Students">
            <h2 className="mb-3 text-lg font-semibold leading-9">Students</h2>
            {attempts.error ? <Alert>{attempts.error}</Alert> : null}
            <ul className="sheet divide-y divide-rule/70">
              {list.map((attempt) => (
                <li key={attempt.id} className="flex items-center gap-3 px-5 py-3">
                  <Avatar name={attempt.full_name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{attempt.full_name}</span>
                    <span className="text-xs text-muted">{attempt.submitted_at ? formatDateTime(attempt.submitted_at) : 'Taking it now'}</span>
                  </span>
                  {attempt.status === 'submitted' ? null : (
                    <span className="font-semibold tabular-nums">
                      {attempt.score ?? '–'}
                      <span className="text-sm font-normal text-muted"> / {attempt.max_marks ?? quiz.total_marks}</span>
                    </span>
                  )}
                  {attempt.status === 'in_progress' ? null : (
                    <Button size="sm" variant={attempt.status === 'submitted' ? 'primary' : 'ghost'} onClick={() => setEvaluating(attempt.id)}>
                      {attempt.status === 'submitted' ? 'Mark answers' : 'Change'}
                    </Button>
                  )}
                </li>
              ))}
              {missing.map((row) => (
                <li key={`missing-${row.id}`} className="flex items-center gap-3 px-5 py-3">
                  <Avatar name={row.full_name} className="grayscale" />
                  <span className="min-w-0 flex-1 truncate text-sm">{row.full_name}</span>
                  <span className="text-xs text-muted">Not taken</span>
                </li>
              ))}
              {attempts.data && !list.length && !missing.length ? <li><EmptyState title="No students in this class" /></li> : null}
            </ul>
          </section>
        ) : null}
      </div>

      {questionOpen ? (
        <QuestionModal
          quizId={quizId}
          question={questionOpen === 'new' ? undefined : questionOpen}
          onClose={() => setQuestionOpen(null)}
          onSaved={() => {
            setQuestionOpen(null);
            setMessage('Question saved.');
            detail.reload();
          }}
        />
      ) : null}

      {settingsOpen ? (
        <QuizModal
          quiz={quiz}
          onClose={() => setSettingsOpen(false)}
          onSaved={() => {
            setSettingsOpen(false);
            setMessage('Settings saved.');
            detail.reload();
          }}
        />
      ) : null}

      {evaluating ? (
        <EvaluateModal
          attemptId={evaluating}
          onClose={() => setEvaluating(null)}
          onSaved={() => {
            setEvaluating(null);
            setMessage('Marks saved.');
            detail.reload();
            attempts.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function QuestionModal({ quizId, question, onClose, onSaved }: { quizId: number; question?: Question; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState<QuestionType>(question?.type ?? 'mcq');
  const right = question?.correct_answers ?? [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      let options: Array<{ key: string; text: string }> = [];
      let correctAnswers: string[] = [];
      if (type === 'mcq' || type === 'multiple_select') {
        options = ['a', 'b', 'c', 'd']
          .map((key) => ({ key, text: String(form.get(`option_${key}`) ?? '').trim() }))
          .filter((option) => option.text.length > 0);
        correctAnswers =
          type === 'mcq'
            ? [String(form.get('correct_radio') ?? '')].filter((key) => key.length > 0)
            : options.map((option) => option.key).filter((key) => form.get(`correct_${key}`) === 'on');
      } else if (type === 'true_false') {
        correctAnswers = [String(form.get('correct_tf') ?? 'true')];
      }
      const body = {
        type,
        prompt: form.get('prompt'),
        options,
        correct_answers: correctAnswers,
        marks: Number(form.get('marks')),
        negative_marks: Number(form.get('negative_marks')),
      };
      if (question) await api.put(`/quiz-questions/${question.id}`, body);
      else await api.post(`/quizzes/${quizId}/questions`, body);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={question ? 'Edit question' : 'Add question'} width="max-w-xl">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Type">
          <Select value={type} onChange={(event) => setType(event.target.value as QuestionType)}>
            <option value="mcq">Multiple choice (one answer)</option>
            <option value="multiple_select">Multiple select</option>
            <option value="true_false">True or false</option>
            <option value="short_answer">Short answer</option>
          </Select>
        </Field>
        <Field label="Question"><Textarea name="prompt" rows={3} required minLength={3} defaultValue={question?.prompt} /></Field>
        {type === 'mcq' || type === 'multiple_select' ? (
          <div className="space-y-2">
            {['a', 'b', 'c', 'd'].map((key) => (
              <div key={key} className="flex items-center gap-2">
                <input type={type === 'mcq' ? 'radio' : 'checkbox'} name={type === 'mcq' ? 'correct_radio' : `correct_${key}`} value={key} defaultChecked={right.includes(key)} aria-label={`Option ${key.toUpperCase()} is right`} className="h-4 w-4" />
                <span className="w-4 text-xs text-slate-500">{key}</span>
                <Input name={`option_${key}`} placeholder={`Option ${key.toUpperCase()}`} defaultValue={question?.options.find((option) => option.key === key)?.text} />
              </div>
            ))}
            <p className="text-xs text-slate-400">
              {type === 'mcq' ? 'Use the radio button to mark the one correct option.' : 'Tick every correct option.'}
            </p>
          </div>
        ) : null}
        {type === 'true_false' ? (
          <Field label="Correct answer">
            <Select name="correct_tf" defaultValue={right[0] ?? 'true'}>
              <option value="true">True</option>
              <option value="false">False</option>
            </Select>
          </Field>
        ) : null}
        {type === 'short_answer' ? (
          <p className="text-xs text-slate-500">Short answers are marked by the teacher after submission.</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Marks"><Input name="marks" type="number" min={0.5} step="0.5" defaultValue={question?.marks ?? 1} required /></Field>
          <Field label="Negative marks"><Input name="negative_marks" type="number" min={0} step="0.5" defaultValue={question?.negative_marks ?? 0} /></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>{question ? 'Save question' : 'Add question'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function EvaluateModal({ attemptId, onClose, onSaved }: { attemptId: number; onClose: () => void; onSaved: () => void }) {
  const detail = useAsync(
    () =>
      api.get<{
        questions: Question[];
        answers: Array<{ question_id: number; answer: string[]; awarded_marks: number | null; feedback: string | null; ai_helped: boolean }>;
        student: { full_name: string; institutional_id: string };
        attempt: { feedback: string | null };
        suggestions_available: boolean;
      }>(`/quiz-attempts/${attemptId}/detail`),
    [attemptId],
  );
  const [awards, setAwards] = useState<Record<number, string>>({});
  const [feedbackDraft, setFeedback] = useState<string | null>(null);
  const feedback = feedbackDraft ?? detail.data?.attempt.feedback ?? '';
  const [comments, setComments] = useState<Record<number, { text: string; ai: boolean }>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Written answers need marks. The others are marked already, and can still be corrected.
  const all = detail.data?.questions ?? [];
  const [showAll, setShowAll] = useState(false);
  const shortAnswers = all.filter((question) => showAll || question.type === 'short_answer');
  const given = (id: number) => detail.data?.answers.find((row) => row.question_id === id);
  const answered = (id: number) => (given(id)?.answer ?? []).join(' ').trim() !== '';
  // No answer earns no marks. Every other written answer waits for a mark, so none becomes 0 by accident.
  const award = (id: number) => awards[id] ?? String(given(id)?.awarded_marks ?? (detail.data && !answered(id) ? 0 : ''));
  const unmarked = all.filter((question) => question.type === 'short_answer' && award(question.id) === '').length;
  const comment = (id: number) => comments[id] ?? { text: given(id)?.feedback ?? '', ai: given(id)?.ai_helped ?? false };

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/quiz-attempts/${attemptId}/evaluate`, {
        feedback,
        // Only what a person decided is sent. An automatic mark stays as it is.
        answers: all.filter((question) => question.type === 'short_answer' || awards[question.id] !== undefined || comments[question.id] !== undefined).map((question) => ({
          question_id: question.id,
          awarded_marks: Math.max(0, Number(award(question.id) || 0)),
          feedback: comment(question.id).text,
          ai_helped: comment(question.id).ai,
        })),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Marks for this attempt" width="max-w-xl">
      {detail.loading ? <LoadingBlock /> : null}
      {detail.error ? <Alert>{detail.error}</Alert> : null}
      {detail.data ? (
        <div className="space-y-3">
          {error ? <Alert>{error}</Alert> : null}
          <p className="text-sm text-slate-600">{detail.data.student.full_name}, {detail.data.student.institutional_id}</p>
          {all.some((question) => question.type !== 'short_answer') ? (
            <label className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" className="h-4 w-4" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />
              Also correct questions that were marked automatically
            </label>
          ) : null}
          {shortAnswers.length === 0 ? <p className="text-sm text-slate-500">This quiz has no written answers.</p> : null}
          {shortAnswers.map((question) => {
            const answer = detail.data?.answers.find((row) => row.question_id === question.id);
            return (
              <div key={question.id} className="rounded-xl bg-slate-50 p-4">
                <p className="text-sm font-medium text-slate-800">{question.prompt}</p>
                {question.type === 'short_answer' ? (
                  <p className={cn('mt-2 whitespace-pre-wrap', answered(question.id) ? 'font-serif leading-relaxed' : 'text-sm text-muted')}>{(answer?.answer ?? []).join(' ') || 'Not answered'}</p>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">Answer: {(answer?.answer ?? []).join(' ') || 'Not answered'}</p>
                )}
                <div className="mt-3 grid grid-cols-[6rem_1fr] items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    max={question.marks}
                    step="0.5"
                    value={award(question.id)}
                    onChange={(event) => setAwards((prev) => ({ ...prev, [question.id]: event.target.value }))}
                    aria-label={`Marks for ${question.prompt}`}
                  />
                  <span className="text-xs text-slate-500">of {question.marks}</span>
                </div>
                <AnswerComment
                  attemptId={attemptId}
                  question={question}
                  canSuggest={question.type === 'short_answer' && detail.data!.suggestions_available && (answer?.answer ?? []).join(' ').trim().split(/\s+/).length >= 4}
                  value={comment(question.id)}
                  onChange={(next) => setComments((prev) => ({ ...prev, [question.id]: next }))}
                />
              </div>
            );
          })}
          <Field label="Overall feedback"><Textarea rows={2} value={feedback} onChange={(event) => setFeedback(event.target.value)} /></Field>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {unmarked ? <p className="mr-auto text-sm text-muted">{unmarked === 1 ? 'One answer has' : `${unmarked} answers have`} no mark yet</p> : null}
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button onClick={() => void save()} loading={busy} disabled={unmarked > 0 || (shortAnswers.length === 0 && !Object.keys(awards).length)}>Save marks</Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

/** One comment for one answer. The AI may suggest it, the teacher decides, and the mark stays apart. */
function AnswerComment({ attemptId, question, canSuggest, value, onChange }: { attemptId: number; question: Question; canSuggest: boolean; value: { text: string; ai: boolean }; onChange: (next: { text: string; ai: boolean }) => void }) {
  const [points, setPoints] = useState<Point[] | null>(null);
  const [used, setUsed] = useState<number[]>([]);
  const [shown, setShown] = useState<number | null>(null);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function suggest() {
    setThinking(true);
    setError(null);
    try {
      setPoints((await api.post<{ points: Point[] }>(`/quiz-attempts/${attemptId}/suggestions`, { question_id: question.id })).points);
      setUsed([]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setThinking(false);
    }
  }

  return (
    <div className="mt-3 space-y-3">
      {error ? <Alert>{error}</Alert> : null}
      {points ? (
        <Suggestions
          points={points}
          used={used}
          shown={shown}
          onShow={setShown}
          onUse={(index) => {
            onChange({ text: `${value.text.trimEnd()}${value.text.trim() ? '\n' : ''}${points[index].comment}`, ai: true });
            setUsed((now) => [...now, index]);
          }}
        />
      ) : null}
      <Textarea rows={2} maxLength={1000} value={value.text} onChange={(event) => onChange({ text: event.target.value, ai: value.ai })} aria-label={`Comment on ${question.prompt}`} placeholder="Comment for the student (optional)" />
      {canSuggest && !points ? (
        <Button type="button" size="sm" variant="secondary" loading={thinking} onClick={() => void suggest()}>
          <Sparkles size={15} className="text-violet-mark" aria-hidden />
          {thinking ? 'Reading and checking' : 'Suggest a comment'}
        </Button>
      ) : null}
    </div>
  );
}
