import { ArrowRight, Check, Lightbulb, MessageCircleQuestion, RotateCcw } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EASE, SPRING, Tilt } from '../components/motion';
import { BackLink } from '../components/parts';
import { glow } from '../components/Tile';
import { Alert, Button, LoadingBlock, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { useShortcuts } from '../lib/shortcuts';

interface Question {
  id: number;
  type: 'mcq' | 'multiple_select' | 'true_false';
  prompt: string;
  options: Array<{ key: string; text: string }>;
  course_code: string;
  course_title: string;
  reason: string;
}

export interface PracticeDay {
  questions: Question[];
  done_today: number;
  pool: number;
  next_in_days: number | null;
  days: Array<{ in_days: number; count: number }>;
  concept?: string | null;
}

interface Verdict {
  correct: boolean;
  correct_answers: string[];
  explanation: string | null;
  returns_in_days: number;
}

const dayName = (inDays: number, style: 'long' | 'short' = 'long') => new Date(Date.now() + inDays * 86_400_000).toLocaleDateString('en-IN', { weekday: style });
const returns = (days: number) => (days <= 1 ? 'tomorrow' : days < 7 ? `on ${dayName(days)}` : days < 14 ? 'in about a week' : days < 28 ? 'in about two weeks' : 'in about a month');
const SLOTS = ['Tomorrow', 'In a few days', 'Next week or later'];
const slotOf = (days: number) => (days <= 1 ? 0 : days < 7 ? 1 : 2);

/** The seven days ahead, and how many questions come back on each. */
export function ReturnStrip({ days }: { days: PracticeDay['days'] }) {
  const most = Math.max(1, ...days.map((day) => day.count));
  return (
    <ol className="grid grid-cols-7 gap-2" aria-label="Questions coming back this week">
      {days.map((day) => (
        <li key={day.in_days} className="text-center">
          <span className="track relative block h-20 overflow-hidden rounded-lg" aria-hidden>
            <motion.span
              initial={{ y: '100%' }}
              animate={{ y: `${100 - (day.count / most) * 100}%` }}
              transition={{ duration: 0.7, ease: EASE, delay: day.in_days * 0.04 }}
              className="absolute inset-0 rounded-lg bg-linear-to-b from-[#a98bff] to-violet-solid"
            />
          </span>
          <span className="mt-1.5 block text-sm font-semibold tabular-nums">{day.count}</span>
          <span className="block text-xs text-muted">{dayName(day.in_days, 'short')}</span>
        </li>
      ))}
    </ol>
  );
}

export default function PracticePage() {
  const [params] = useSearchParams();
  const course = params.get('course');
  const concept = params.get('concept');
  const [extra, setExtra] = useState(false);
  const [running, setRunning] = useState<Question[] | null>(null);
  const { data, loading, error, reload } = useAsync(
    () => api.get<PracticeDay>(`/practice/today?${new URLSearchParams({ ...(course ? { course_id: course } : {}), ...(concept ? { concept_id: concept } : {}), ...(extra ? { extra: '1' } : {}) })}`),
    [course, concept, extra],
  );

  if (running) {
    return (
      <Session
        questions={running}
        onDone={() => {
          setRunning(null);
          setExtra(false);
          reload();
        }}
      />
    );
  }
  if (loading) return <LoadingBlock label="Choosing your questions" />;
  if (error || !data) {
    return (
      <div className="max-w-xl space-y-3">
        <Alert>{error}</Alert>
        <Button onClick={reload}>Try again</Button>
      </div>
    );
  }

  const count = data.questions.length;
  const title = count ? `${count} ${count === 1 ? 'question' : 'questions'}${extra ? ' to go over' : ' today'}` : data.pool ? 'Nothing to practise today' : 'No practice questions yet';
  const detail = count
    ? `About ${Math.max(1, Math.round(count * 0.8))} ${count < 2 ? 'minute' : 'minutes'}. Each one says why it was chosen.`
    : data.pool
      ? data.next_in_days
        ? `Your next questions come back ${returns(data.next_in_days)}.`
        : 'You have done today’s questions. More are ready tomorrow.'
      : data.concept
        ? 'Your teacher has not linked a question to this concept yet.'
        : 'They appear once your teacher approves some for your subject.';

  return (
    <div className="mx-auto max-w-5xl">
      {data.concept ? <BackLink to={course ? `/subjects/${course}?tab=map` : '/practice'}>Back to the subject map</BackLink> : null}
      <h1 className="text-3xl font-semibold">{data.concept ? `Practice: ${data.concept}` : 'Practice'}</h1>
      <p className="mt-0.5 text-muted">Get one wrong and it returns tomorrow. Get it right and it returns after 3, 7, 14, then 30 days.</p>
      <div className="relative mt-8">
        {/* The rest of the deck, under the top card. */}
        {count > 1 ? <span className="sheet absolute inset-x-6 -bottom-5 h-24" aria-hidden /> : null}
        {count > 0 ? <span className="sheet absolute inset-x-3 -bottom-2.5 h-24" aria-hidden /> : null}
        <Tilt max={4} className="deep aurora relative rounded-3xl p-7 shadow-float sm:p-10">
          <p className="text-sm text-on-deep">{count ? data.questions[0].reason : 'Practice'}</p>
          <p className="mt-2 text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">{title}</p>
          <p className="mt-3 max-w-xl text-on-deep">{detail}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            {count ? (
              <button type="button" onClick={() => setRunning(data.questions)} className="btn btn-white inline-flex min-h-12 items-center gap-2 rounded-xl px-7 font-semibold">
                Start practice
                <ArrowRight size={18} aria-hidden />
              </button>
            ) : data.pool ? (
              <button type="button" onClick={() => setExtra(true)} className="btn btn-white min-h-12 rounded-xl px-7 font-semibold">
                Practise anyway
              </button>
            ) : (
              <Link to="/tutor" className="btn btn-white inline-flex min-h-12 items-center rounded-xl px-7 font-semibold">
                Ask the tutor
              </Link>
            )}
          </div>
          {extra ? <p className="mt-4 text-sm text-on-deep">Getting an early question right does not change when it returns.</p> : null}
        </Tilt>
      </div>
      {data.pool ? (
        <section className="sheet mt-12 p-6" aria-label="This week">
          <h2 className="mb-4 font-semibold">When your questions come back</h2>
          <ReturnStrip days={data.days} />
        </section>
      ) : null}
    </div>
  );
}

const flight = {
  enter: { opacity: 0, y: -24, scale: 0.97 },
  rest: { opacity: 1, y: 0, scale: 1, x: 0 },
  // The answered card slides into the slot it will return from.
  leave: (slot: number) => ({ opacity: 0, x: `${(slot - 1) * 34}%`, y: 260, scale: 0.18, transition: { duration: 0.36, ease: EASE } }),
};

function Session({ questions, onDone }: { questions: Question[]; onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [slots, setSlots] = useState([0, 0, 0]);
  const [right, setRight] = useState(0);
  // Kept after the answer is cleared, because the old card is still flying.
  const [leaving, setLeaving] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const question = questions[index];
  const many = question?.type === 'multiple_select';

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [index]);
  useEffect(() => {
    if (verdict) feedback.current?.focus({ preventScroll: true });
  }, [verdict]);

  function pick(key: string) {
    if (verdict || busy) return;
    setPicked((now) => (many ? (now.includes(key) ? now.filter((item) => item !== key) : [...now, key]) : [key]));
  }

  async function check() {
    if (!picked.length || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await api.post<Verdict>(`/practice/questions/${question.id}/answer`, { answer: picked });
      setVerdict(result);
      setRight((n) => n + (result.correct ? 1 : 0));
    } catch (err) {
      setProblem(`Not checked yet. Your choice is kept. ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  function next() {
    if (!verdict) return;
    const slot = slotOf(verdict.returns_in_days);
    setLeaving(slot);
    setSlots((all) => all.map((n, at) => (at === slot ? n + 1 : n)));
    setIndex((n) => n + 1);
    setPicked([]);
    setVerdict(null);
  }

  useShortcuts([
    {
      keys: '1 to 6',
      label: 'Choose an answer',
      group: 'page',
      match: (key) => /^[1-6]$/.test(key),
      run: (key) => {
        const option = question?.options[Number(key) - 1];
        if (option) pick(option.key);
      },
    },
  ]);

  const answerText = verdict ? question.options.filter((option) => verdict.correct_answers.includes(option.key)).map((option) => option.text).join(', ') : '';

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center gap-4">
        <button type="button" onClick={onDone} className="min-h-10 text-sm text-muted hover:text-ink">
          Leave practice
        </button>
        <span className="track h-2 flex-1 overflow-hidden rounded-full" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={index}>
          <motion.span animate={{ scaleX: index / questions.length }} initial={false} transition={SPRING} className="block h-full origin-left rounded-full bg-linear-to-b from-[#a98bff] to-violet-solid" />
        </span>
        <span className="text-sm tabular-nums text-muted">
          {Math.min(index + 1, questions.length)} of {questions.length}
        </span>
      </div>

      <AnimatePresence mode="wait" custom={leaving}>
        {question ? (
          <motion.section
            key={question.id}
            custom={leaving}
            variants={flight}
            initial="enter"
            animate="rest"
            exit="leave"
            transition={{ duration: 0.3, ease: EASE }}
            className="sheet glow p-6 shadow-float sm:p-8"
            style={glow('violet')}
          >
            <p className="flex items-start gap-2 text-sm font-medium text-violet-ink">
              <Lightbulb size={17} className="mt-0.5 shrink-0" aria-hidden />
              {question.reason}
            </p>
            <h1 ref={heading} tabIndex={-1} className="mt-3 text-2xl font-semibold leading-snug tracking-tight outline-none">
              {question.prompt}
            </h1>
            <p className="mt-1 text-xs text-muted">
              {question.course_title}
              {many ? '. Choose every answer that applies' : ''}
            </p>
            <div role={many ? 'group' : 'radiogroup'} aria-label="Answers" className="mt-6 space-y-3">
              {question.options.map((option, at) => {
                const on = picked.includes(option.key);
                const correct = verdict?.correct_answers.includes(option.key);
                return (
                  <label
                    key={option.key}
                    className={cn(
                      'flex min-h-14 items-center gap-4 rounded-xl border px-4 py-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action',
                      !verdict && 'cursor-pointer',
                      correct ? 'border-green-mark bg-green-soft' : on ? (verdict ? 'border-edge bg-slate-100' : 'border-violet-mark bg-violet-soft shadow-well') : 'border-line bg-raised shadow-lift',
                    )}
                  >
                    <input type={many ? 'checkbox' : 'radio'} name="answer" className="sr-only" checked={on} disabled={Boolean(verdict) || busy} onChange={() => pick(option.key)} />
                    <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm font-semibold', correct ? 'bg-green-solid text-white' : on && !verdict ? 'bg-violet-solid text-white' : 'bg-slate-100 text-muted')} aria-hidden>
                      {correct ? <Check size={16} strokeWidth={3} /> : at + 1}
                    </span>
                    <span className={cn((on || correct) && 'font-medium')}>
                      {option.text}
                      {verdict && on ? <span className="ml-2 text-xs font-normal text-muted">your answer</span> : null}
                    </span>
                  </label>
                );
              })}
            </div>
            {problem ? <div className="mt-4"><Alert tone="amber">{problem}</Alert></div> : null}
            <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
              {verdict ? (
                <div ref={feedback} tabIndex={-1} role="status" className="min-w-52 flex-1 outline-none!">
                  <p className="font-semibold">{verdict.correct ? 'Right.' : `Not this one. The answer is ${answerText}.`}</p>
                  {verdict.explanation ? <p className="mt-1 text-sm text-slate-700">{verdict.explanation}</p> : null}
                  <p className="mt-1 text-sm text-muted">You will see this again {returns(verdict.returns_in_days)}.</p>
                </div>
              ) : (
                <span />
              )}
              <span className="flex gap-2">
                {verdict && !verdict.correct ? (
                  <Link to="/tutor" state={{ question: question.prompt }}>
                    <Button variant="secondary">
                      <MessageCircleQuestion size={17} aria-hidden />
                      Ask the tutor
                    </Button>
                  </Link>
                ) : null}
                {verdict ? (
                  <Button onClick={next}>{index + 1 < questions.length ? 'Next question' : 'Finish'}</Button>
                ) : (
                  <Button onClick={() => void check()} loading={busy} disabled={!picked.length}>
                    Check answer
                  </Button>
                )}
              </span>
            </div>
          </motion.section>
        ) : (
          <motion.section key="done" variants={flight} initial="enter" animate="rest" className="deep aurora rounded-3xl p-8 text-center shadow-float sm:p-12" role="status">
            <p className="text-4xl font-semibold tracking-tight">Done for today</p>
            <p className="mt-3 text-on-deep">
              {right} right{slots[0] ? `, ${slots[0]} coming back tomorrow` : ''}.
            </p>
            <button type="button" onClick={onDone} className="btn btn-white mt-8 inline-flex min-h-12 items-center gap-2 rounded-xl px-7 font-semibold">
              <RotateCcw size={17} aria-hidden />
              See when they come back
            </button>
          </motion.section>
        )}
      </AnimatePresence>

      <ul className="mt-8 grid grid-cols-3 gap-3" aria-label="Where answered questions go">
        {SLOTS.map((label, at) => (
          <li key={label} className="well rounded-2xl p-3 text-center">
            <motion.span key={slots[at]} initial={{ scale: slots[at] ? 1.35 : 1 }} animate={{ scale: 1 }} transition={SPRING} className="block text-2xl font-semibold tabular-nums">
              {slots[at]}
            </motion.span>
            <span className="text-xs text-muted">{label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
