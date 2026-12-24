import { ArrowUp, ClipboardCheck, FileClock, ListChecks, Megaphone, MessageCircleQuestion, NotebookPen, Repeat2, Sparkles, Trophy } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AreaTrend, Gauge, Meter } from '../components/charts';
import { CountUp, Reveal, RevealItem, Tilt } from '../components/motion';
import { DateChip, Tile, glow } from '../components/Tile';
import { Alert, Button, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { usePolling } from '../lib/usePolling';
import { attendancePlan, attendanceTrend, attended } from '../lib/attendance';
import { useAuth } from '../lib/auth';

interface ClassSlot {
  id: number;
  course_id: number;
  start_time: string;
  end_time: string;
  room: string;
  code: string;
  title: string;
  teacher_name: string;
  session_status: string | null;
  topic: string | null;
  attendance_status: string | null;
}

interface OpenWork {
  kind: 'assignment' | 'quiz';
  id: number;
  title: string;
  course_code: string;
  due_at: string;
  marks: number;
  in_progress: boolean;
}

export interface StudentDash {
  role: 'student';
  today: string;
  day_of_week: number;
  today_classes: ClassSlot[];
  open_work: OpenWork[];
  attendance: Array<{ course_id: number; code: string; title: string; marks: Array<{ date: string; status: string }> }>;
  attendance_required: number;
  upcoming_exams: Array<{ id: number; code: string; course_title: string; exam_type: string; exam_date: string; start_time: string; room: string }>;
  recent_results: Array<{ id: number; exam_type: string; max_marks: number; marks: number | null; code: string }>;
  announcements: Array<{ id: number; title: string; course_code: string | null }>;
}

const MINUTE = 60_000;
const DAY = 86_400_000;

const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
};

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const shortDate = (value: string) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const clock = (value: string) => new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Why this work is where it is in the list, in words a student would use. */
function dueReason(work: OpenWork, now: Date): string {
  const due = new Date(work.due_at);
  const left = due.getTime() - now.getTime();
  if (work.in_progress) return `You started this quiz. ${Math.max(1, Math.round(left / MINUTE))} minutes left`;
  const days = Math.round((startOfDay(due) - startOfDay(now)) / DAY);
  const verb = work.kind === 'quiz' ? 'Closes' : 'Due';
  if (left < 0) return `Was due ${days === 0 ? 'today' : days === -1 ? 'yesterday' : shortDate(work.due_at)}. You can still submit it as late`;
  if (days === 0) return `${verb} today at ${clock(work.due_at)}`;
  if (days === 1) return `${verb} tomorrow at ${clock(work.due_at)}`;
  return `${verb} in ${days} days`;
}

const workLink = (work: OpenWork) => (work.kind === 'quiz' ? '/quiz' : `/assignments/${work.id}`);
const workAction = (work: OpenWork) =>
  work.in_progress ? 'Continue quiz' : work.kind === 'quiz' ? 'Open quiz' : 'Open assignment';

type SlotState = 'cancelled' | 'over' | 'now' | 'next' | 'later';

function slotStates(classes: ClassSlot[], now: Date): SlotState[] {
  const minutes = now.getHours() * 60 + now.getMinutes();
  let nextFound = false;
  return classes.map((slot) => {
    if (slot.session_status === 'cancelled') return 'cancelled';
    if (slot.session_status === 'completed' || minutesOf(slot.end_time) <= minutes) return 'over';
    if (minutesOf(slot.start_time) <= minutes) return 'now';
    if (nextFound) return 'later';
    nextFound = true;
    return 'next';
  });
}

export function StudentTodayError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="max-w-xl space-y-3">
      <h1 className="text-3xl font-semibold">Today could not be opened</h1>
      <Alert>{message}</Alert>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}

const greeting = (hour: number) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');

export function StudentToday({ data }: { data: StudentDash }) {
  const { user } = useAuth();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), MINUTE);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <Reveal className="grid gap-4 md:grid-cols-2 lg:gap-5 xl:grid-cols-12">
      <Hero data={data} now={now} name={user?.full_name.split(' ')[0] ?? ''} />
      <AttendanceTile data={data} />
      <WorkTile work={data.open_work} now={now} />
      <MarksTile results={data.recent_results} />
      <ExamsTile exams={data.upcoming_exams} now={now} />
      <TutorTile />
      <Tile title="Notices" icon={Megaphone} tone="sky" to="/announcements" className="xl:col-span-3">
        {data.announcements.length ? (
          <ul className="space-y-3 text-sm">
            {data.announcements.slice(0, 3).map((notice) => (
              <li key={notice.id} className="flex gap-3 leading-snug">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-solid" aria-hidden />
                {notice.title}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No new notices.</p>
        )}
      </Tile>
    </Reveal>
  );
}

/** The one thing to do now, beside the rest of the day. */
function Hero({ data, now, name }: { data: StudentDash; now: Date; name: string }) {
  const states = slotStates(data.today_classes, now);
  const current = data.today_classes[states.indexOf('now')];
  const first = data.open_work[0];
  const live = usePolling(() => api.get<{ poll: { status: string; prompt: string; my_answer: string | null; course_title: string } | null }>('/polls/live'), 15_000, 'hero').data?.poll;
  const practice = useAsync(() => api.get<{ questions: Array<{ reason: string }>; pool: number }>('/practice/today'), []).data;
  const ready = practice?.questions.length ?? 0;

  let lead: { label: string; title: string; detail: string; action?: ReactNode };
  if (live?.status === 'open' && !live.my_answer) {
    lead = { label: 'Your class has a question', title: live.prompt, detail: live.course_title, action: <HeroLink to="/pulse">Answer now</HeroLink> };
  } else if (current) {
    lead = {
      label: 'On now',
      title: current.title,
      detail: `${current.room}, until ${current.end_time}${current.attendance_status ? `. You are marked ${current.attendance_status}` : ''}`,
      action: current.attendance_status ? undefined : <HeroLink to="/qr-attendance">Check in</HeroLink>,
    };
  } else if (first) {
    lead = {
      label: 'Do this first',
      title: first.title,
      detail: `${dueReason(first, now)}. ${first.course_code}, ${first.marks} marks`,
      action: <HeroLink to={workLink(first)}>{workAction(first)}</HeroLink>,
    };
  } else if (ready) {
    lead = {
      label: 'A good time to practise',
      title: `${ready} ${ready === 1 ? 'question is' : 'questions are'} ready`,
      detail: practice!.questions[0].reason,
      action: <HeroLink to="/practice">Start practice</HeroLink>,
    };
  } else {
    lead = {
      label: 'All clear',
      title: 'No work is waiting',
      detail: 'Everything set for your subjects is submitted. This is a good time to revise.',
      action: <HeroLink to="/tutor">Ask the tutor</HeroLink>,
    };
  }

  // How much of the current class has passed.
  const minutes = now.getHours() * 60 + now.getMinutes();
  const progress = current ? ((minutes - minutesOf(current.start_time)) / (minutesOf(current.end_time) - minutesOf(current.start_time))) * 100 : 0;

  return (
    <RevealItem className="md:col-span-2 xl:col-span-12">
      <Tilt className="deep aurora grid gap-8 rounded-3xl p-6 shadow-float sm:p-8 lg:grid-cols-[1.5fr_1fr]">
      <div className="flex min-w-0 flex-col">
        <h1 className="text-lg font-medium text-on-deep">
          {greeting(now.getHours())}, {name}
        </h1>
        <div className="mt-auto pt-10">
          <p className="inline-flex items-center gap-2 text-sm font-medium text-[#ffcf5c]">
            {current ? (
              <span className="relative flex h-2.5 w-2.5" aria-hidden>
                <span className="absolute inset-0 animate-ping rounded-full bg-[#ffcf5c] opacity-60" />
                <span className="relative h-2.5 w-2.5 rounded-full bg-[#ffcf5c]" />
              </span>
            ) : null}
            {lead.label}
          </p>
          <p className="mt-2 max-w-xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">{lead.title}</p>
          <p className="mt-3 text-on-deep">{lead.detail}</p>
          {current ? (
            <div className="mt-5 h-1.5 max-w-md overflow-hidden rounded-full bg-white/15" role="progressbar" aria-label="Class progress" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-[#ffcf5c] transition-[width] duration-1000" style={{ width: `${progress}%` }} />
            </div>
          ) : null}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {lead.action}
            {ready && (live?.status === 'open' || current || first) ? (
              <Link to="/practice" className="glass inline-flex min-h-12 items-center gap-2.5 px-5 text-sm font-medium transition-colors hover:bg-white/20">
                <Repeat2 size={17} aria-hidden />
                {ready} to practise
              </Link>
            ) : null}
          </div>
        </div>
      </div>

      <div className="glass flex min-w-0 flex-col p-5">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          <Link to="/timetable" className="text-xs text-on-deep underline-offset-4 hover:text-white hover:underline">
            Week
          </Link>
        </div>
        {data.today_classes.length === 0 ? (
          <p className="my-auto py-6 text-center text-on-deep">{data.day_of_week === 0 ? 'No classes on Sunday.' : 'No classes on your timetable today.'}</p>
        ) : (
          <ol className="relative space-y-1 before:absolute before:bottom-5 before:left-[4.05rem] before:top-5 before:w-px before:bg-white/20">
            {data.today_classes.map((slot, index) => {
              const state = states[index];
              return (
                <li key={slot.id} className={cn('grid grid-cols-[3rem_1rem_1fr] items-center gap-2 rounded-xl py-2.5', state === 'over' && 'text-on-deep-soft')}>
                  <span className="text-right text-xs tabular-nums">{slot.start_time}</span>
                  <span className={cn('relative mx-auto h-2.5 w-2.5 rounded-full border-2', state === 'now' ? 'border-[#ffcf5c] bg-[#ffcf5c]' : 'border-white/70 bg-[#1b2a78]')} aria-hidden />
                  <span className="min-w-0">
                    <span className={cn('block truncate text-sm font-medium', state === 'cancelled' && 'line-through')}>{slot.title}</span>
                    <span className="block truncate text-xs text-on-deep-soft">
                      {state === 'cancelled' ? 'Cancelled' : slot.attendance_status ? `Marked ${slot.attendance_status}` : `${slot.room}${state === 'now' ? ', on now' : state === 'next' ? ', next' : ''}`}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {data.upcoming_exams[0] ? (
          <p className="mt-auto border-t border-white/15 pt-3 text-xs text-on-deep">
            Next exam: {data.upcoming_exams[0].course_title}, {shortDate(data.upcoming_exams[0].exam_date)}
          </p>
        ) : null}
      </div>
      </Tilt>
    </RevealItem>
  );
}

function HeroLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="btn btn-white inline-flex min-h-12 items-center rounded-xl px-7 font-semibold"
    >
      {children}
    </Link>
  );
}

function AttendanceTile({ data }: { data: StudentDash }) {
  const required = data.attendance_required;
  const all = data.attendance.flatMap((course) => course.marks);
  const overall = all.length ? Math.round((attended(all) / all.length) * 100) : null;
  const trend = attendanceTrend(all);
  const courses = data.attendance
    .map((course) => ({ ...course, present: attended(course.marks), total: course.marks.length }))
    .map((course) => ({ ...course, percent: course.total ? Math.round((course.present / course.total) * 100) : null }))
    .sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101));
  return (
    <Tile title="Attendance" icon={ClipboardCheck} tone="green" to="/attendance" className="md:col-span-2 xl:col-span-7">
      {overall === null ? (
        <p className="text-sm text-muted">Your attendance appears here after the first class is marked.</p>
      ) : (
        <div className="grid flex-1 gap-6 sm:grid-cols-[auto_1fr]">
          <div className="flex flex-col items-center">
            <Gauge percent={overall} target={required} size={164}>
              {attended(all)} of {all.length}
            </Gauge>
            <p className="-mt-2 text-xs text-muted">{required}% required</p>
            {trend.length > 1 ? (
              <div className="mt-3 w-full min-w-44">
                <AreaTrend name="Overall attendance" points={trend} target={required} tone="green" height={70} />
              </div>
            ) : null}
          </div>
          <ul className="flex flex-col justify-between gap-4">
            {courses.map((course) => {
              const low = course.percent !== null && course.percent < required;
              return (
                <li key={course.course_id}>
                  <p className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium">{course.title}</span>
                    <span className={cn('font-semibold tabular-nums', low && 'text-danger')}>{course.percent === null ? 'New' : `${course.percent}%`}</span>
                  </p>
                  <Meter percent={course.percent ?? 0} target={required} tone={low ? 'orange' : 'green'} className="mt-2" />
                  <p className={cn('mt-1.5 text-xs', low ? 'font-medium text-orange-ink' : 'text-muted')}>
                    {attendancePlan(course.present, course.total, required)}
                    {low ? (
                      <Link to={`/planner?course=${course.course_id}`} className="ml-2 underline underline-offset-4">
                        Plan it
                      </Link>
                    ) : null}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Tile>
  );
}

function WorkTile({ work, now }: { work: OpenWork[]; now: Date }) {
  return (
    <Tile title="Work to do" icon={NotebookPen} tone="orange" to="/assignments" className="md:col-span-2 xl:col-span-5">
      {work.length === 0 ? (
        <p className="text-sm text-muted">Nothing is due. Everything is submitted.</p>
      ) : (
        <ul className="-mx-2 space-y-1">
          {work.map((row) => {
            const left = new Date(row.due_at).getTime() - now.getTime();
            const urgent = left < 2 * DAY;
            return (
              <li key={`${row.kind}-${row.id}`}>
                <Link to={workLink(row)} className="group flex items-center gap-3.5 rounded-xl p-2 transition hover:bg-ink/4">
                  <DateChip date={row.due_at} tone={urgent ? 'orange' : row.kind === 'quiz' ? 'violet' : 'blue'} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-medium leading-snug">
                      <span className="truncate">{row.title}</span>
                      {row.kind === 'quiz' ? <ListChecks size={15} className="shrink-0 text-violet-mark" aria-label="Quiz" /> : null}
                    </span>
                    <span className={cn('block text-xs', urgent ? 'font-medium text-orange-ink' : 'text-muted')}>{dueReason(row, now)}</span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-muted">
                    <span className="block font-medium text-ink">{row.marks} marks</span>
                    {row.course_code}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}

function MarksTile({ results }: { results: StudentDash['recent_results'] }) {
  const rows = results.slice(0, 4).map((row) => ({ ...row, percent: Math.round(((row.marks ?? 0) / row.max_marks) * 100) }));
  const average = rows.length ? Math.round(rows.reduce((sum, row) => sum + row.percent, 0) / rows.length) : 0;
  return (
    <Tile title="Marks" icon={Trophy} tone="amber" to="/results" className="xl:col-span-3">
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Marks appear here once your teacher publishes them.</p>
      ) : (
        <>
          <p className="text-4xl font-semibold tabular-nums tracking-tight">
            <CountUp value={average} suffix="%" />
          </p>
          <p className="text-xs text-muted">Average of your last {rows.length} results</p>
          <ul className="mt-4 space-y-3">
            {rows.map((row) => (
              <li key={row.id} title={`${row.code} ${row.exam_type.replace('_', ' ')}`}>
                <p className="flex justify-between text-xs">
                  <span>
                    {row.code} <span className="text-muted">{row.exam_type.replace('_', ' ')}</span>
                  </span>
                  <span className="font-medium tabular-nums">
                    {row.marks}/{row.max_marks}
                  </span>
                </p>
                <Meter percent={row.percent} tone="amber" className="mt-1 h-1.5" />
              </li>
            ))}
          </ul>
        </>
      )}
    </Tile>
  );
}

function ExamsTile({ exams, now }: { exams: StudentDash['upcoming_exams']; now: Date }) {
  const days = (date: string) => Math.round((startOfDay(new Date(`${date}T00:00`)) - startOfDay(now)) / DAY);
  const [next, ...later] = exams;
  return (
    <Tile title="Examinations" icon={FileClock} tone="pink" to="/exams" className="xl:col-span-3">
      {!next ? (
        <p className="text-sm text-muted">No examinations are scheduled.</p>
      ) : (
        <>
          <p className="text-4xl font-semibold tabular-nums tracking-tight">
            {days(next.exam_date) === 0 ? 'Today' : days(next.exam_date) === 1 ? 'Tomorrow' : <CountUp value={days(next.exam_date)} suffix=" days" />}
          </p>
          <p className="text-xs text-muted">
            Until {next.course_title}, {shortDate(next.exam_date)} at {next.start_time}
          </p>
          <ol className="relative mt-4 space-y-3 before:absolute before:bottom-2 before:left-[3px] before:top-2 before:w-px before:bg-ink/12">
            {[next, ...later].slice(0, 4).map((exam, index) => (
              <li key={exam.id} className="relative flex justify-between gap-3 pl-5 text-xs">
                <span className={cn('absolute left-0 top-1 h-[7px] w-[7px] rounded-full', index ? 'bg-slate-300' : 'bg-pink-solid ring-4 ring-pink-soft')} aria-hidden />
                <span className="min-w-0 truncate">{exam.course_title}</span>
                <span className="shrink-0 tabular-nums text-muted">{shortDate(exam.exam_date)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </Tile>
  );
}

function TutorTile() {
  const navigate = useNavigate();
  const [question, setQuestion] = useState('');
  return (
    <RevealItem role="region" aria-labelledby="ask-heading" className="sheet glow flex min-w-0 flex-col p-5 xl:col-span-3" style={glow('violet')}>
      <MessageCircleQuestion size={19} strokeWidth={1.75} className="text-violet-mark" aria-hidden />
      <h2 id="ask-heading" className="mt-4 text-2xl font-semibold leading-tight tracking-tight">
        Stuck on something?
      </h2>
      <p className="mt-1.5 text-sm text-muted">The tutor answers from your own subject notes and shows the source.</p>
      <form
        className="mt-auto pt-5"
        onSubmit={(event) => {
          event.preventDefault();
          navigate('/tutor', { state: { question: question.trim() } });
        }}
      >
        <div className="flex items-center gap-2 rounded-xl border border-ink/10 bg-sheet p-1.5 pl-3.5 shadow-[0_6px_18px_-8px_rgb(122_77_240/0.45)] transition focus-within:border-violet-mark">
          <Sparkles size={16} className="shrink-0 text-violet-mark" aria-hidden />
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            aria-label="Your question"
            placeholder="Your question"
            maxLength={1000}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
          />
          <button type="submit" aria-label="Open in the tutor" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-solid text-white transition hover:bg-violet-ink active:scale-95">
            <ArrowUp size={18} aria-hidden />
          </button>
        </div>
      </form>
    </RevealItem>
  );
}
