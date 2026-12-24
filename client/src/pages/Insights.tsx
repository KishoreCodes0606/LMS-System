import { CalendarClock, Check, ClipboardCheck, History, Lamp, Lightbulb, NotebookPen, TriangleAlert, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AreaTrend, Gauge, Meter } from '../components/charts';
import { Reveal, RevealItem } from '../components/motion';
import { DateChip, Tile } from '../components/Tile';
import { Alert, LoadingBlock, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { confirmAction } from '../lib/confirm';
import { formatDate } from '../lib/format';
import type { Tone } from '../lib/tones';

interface CourseAttendance {
  id: number;
  code: string;
  title: string;
  eligible: number;
  attended: number;
  absent: number;
  late: number;
  excused: number;
  percent: number | null;
}

interface Insights {
  attendance: {
    eligible: number;
    attended: number;
    percent: number | null;
    courses: CourseAttendance[];
    trend: Array<{ month: string; marked: number; attended: number; percent: number | null }>;
  };
  assignments: {
    total: number;
    submitted: number;
    pending: number;
    overdue: number;
    late: number;
    reviewed: number;
    completion_percent: number | null;
  };
  assessment: Array<{
    course_id: number;
    code: string;
    assignment_marks: number;
    assignment_max: number;
    exam_marks: number;
    exam_max: number;
    percent: number | null;
  }>;
  activity: Array<{
    kind: string;
    title: string;
    at: string;
    marks: number | null;
    max_marks: number;
    code: string;
  }>;
  upcoming: {
    assignments: Array<{ id: number; title: string; due_at: string; code: string }>;
    exams: Array<{ id: number; exam_type: string; exam_date: string; start_time: string; room: string | null; code: string }>;
  };
  recommendations: Array<{ tone: 'amber' | 'blue' | 'green'; title: string; detail: string }>;
  generated_at: string;
}

export default function InsightsPage() {
  const { data, loading, error } = useAsync(() => api.get<Insights>('/insights/me'), []);

  if (loading) return <LoadingBlock label="Building your insights" />;
  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;

  const months = data.attendance.trend.filter((month) => month.percent !== null);
  const { assignments } = data;
  const next = [
    ...data.upcoming.assignments.map((row) => ({ key: `a-${row.id}`, date: row.due_at, title: row.title, note: `${row.code} assignment`, to: `/assignments/${row.id}`, tone: 'orange' as Tone })),
    ...data.upcoming.exams.map((row) => ({ key: `e-${row.id}`, date: row.exam_date, title: `${row.code} ${row.exam_type.replace('_', ' ')}`, note: `${row.start_time}, ${row.room || 'room to be announced'}`, to: '/exams', tone: 'pink' as Tone })),
  ].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

  return (
    <div>
      <h1 className="text-3xl font-semibold">Insights</h1>
      <p className="mt-0.5 text-muted">Built only from your own records. You are never compared with anyone.</p>

      <Reveal className="mt-5 grid gap-5 xl:grid-cols-12">
        <RevealItem className="deep aurora rounded-3xl p-6 shadow-float sm:p-7 xl:col-span-7">
          <h2 className="text-2xl font-semibold tracking-tight">What to do next</h2>
          <ul className="mt-5 space-y-3">
            {data.recommendations.map((item, index) => {
              const Icon = item.tone === 'amber' ? TriangleAlert : item.tone === 'green' ? Check : Lightbulb;
              return (
                <li key={index} className="glass flex gap-4 p-4">
                  <Icon size={20} strokeWidth={1.75} className={cn('mt-0.5 shrink-0', item.tone === 'amber' ? 'text-[#ffcf5c]' : item.tone === 'green' ? 'text-[#6fe0b2]' : 'text-[#a9bcff]')} aria-hidden />
                  <div>
                    <p className="font-medium leading-snug">{item.title}</p>
                    <p className="mt-0.5 text-sm text-on-deep">{item.detail}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </RevealItem>

        <Tile title="Assignments" icon={NotebookPen} tone="orange" to="/assignments" className="xl:col-span-5">
          <div className="flex flex-wrap items-center gap-6">
            <Gauge percent={Math.round(assignments.completion_percent ?? 0)} tone="orange" size={150}>
              {assignments.submitted} of {assignments.total}
            </Gauge>
            <dl className="grid flex-1 grid-cols-2 gap-x-4 gap-y-4">
              {[
                ['still open', assignments.pending],
                ['past due', assignments.overdue],
                ['handed in late', assignments.late],
                ['marked', assignments.reviewed],
              ].map(([label, value]) => (
                <div key={label} className="flex flex-col-reverse">
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className="text-2xl font-semibold tabular-nums tracking-tight">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Tile>

        <Tile title="Attendance by month" icon={ClipboardCheck} tone="green" to="/attendance" className="xl:col-span-7">
          {months.length > 1 ? (
            <AreaTrend
              name="Monthly attendance"
              tone="green"
              target={75}
              height={200}
              points={months.map((month) => ({ label: new Date(`${month.month}-01T00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }), value: Math.round(month.percent!) }))}
            />
          ) : (
            <p className="text-sm text-muted">The chart appears after two months of classes.</p>
          )}
        </Tile>
        <Tile title="Attendance by subject" icon={ClipboardCheck} tone="green" className="xl:col-span-5">
          <ul className="space-y-4">
            {data.attendance.courses.map((course) => (
              <li key={course.id}>
                <p className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium">{course.title}</span>
                  <span className="font-semibold tabular-nums">{course.percent === null ? 'New' : `${course.percent}%`}</span>
                </p>
                <Meter percent={course.percent ?? 0} target={75} tone={(course.percent ?? 100) < 75 ? 'orange' : 'green'} className="mt-1.5" />
                <p className="mt-1 text-xs text-muted">
                  {course.absent} absent, {course.late} late, {course.excused} excused
                </p>
              </li>
            ))}
          </ul>
        </Tile>

        <Tile title="Marks so far" icon={Trophy} tone="amber" to="/results" className="xl:col-span-4">
          {data.assessment.length === 0 ? <p className="text-sm text-muted">Marks appear once a teacher releases them.</p> : null}
          <ul className="space-y-4">
            {data.assessment.map((row) => (
              <li key={row.course_id}>
                <p className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">{row.code}</span>
                  <span className="font-semibold tabular-nums">{row.percent === null ? '–' : `${row.percent}%`}</span>
                </p>
                <Meter percent={row.percent ?? 0} tone="amber" className="mt-1.5" />
                <p className="mt-1 text-xs text-muted">
                  {row.assignment_max ? `Assignments ${row.assignment_marks} of ${row.assignment_max}` : 'No marked assignments'}
                  {row.exam_max ? `, exams ${row.exam_marks} of ${row.exam_max}` : ''}
                </p>
              </li>
            ))}
          </ul>
        </Tile>
        <Tile title="Coming up" icon={CalendarClock} tone="pink" to="/calendar" className="xl:col-span-4">
          {next.length === 0 ? <p className="text-sm text-muted">Nothing is scheduled.</p> : null}
          <ul className="space-y-1">
            {next.slice(0, 5).map((row) => (
              <li key={row.key}>
                <Link to={row.to} className="-mx-2 flex items-center gap-3 rounded-xl p-2 transition hover:bg-slate-50">
                  <DateChip date={row.date} tone={row.tone} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium first-letter:uppercase">{row.title}</span>
                    <span className="block truncate text-xs text-muted">{row.note}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Tile>
        <StudyTile />
        <Tile title="Recently" icon={History} tone="sky" className="xl:col-span-4">
          {data.activity.length === 0 ? <p className="text-sm text-muted">Your submissions and results appear here.</p> : null}
          <ul className="divide-y divide-rule/70">
            {data.activity.slice(0, 6).map((item, index) => (
              <li key={index} className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{item.kind === 'exam' ? `${item.code} ${item.title.replace('_', ' ')} result` : item.title}</span>
                  <span className="text-xs text-muted">{formatDate(item.at)}</span>
                </span>
                <span className="shrink-0 text-sm font-medium tabular-nums">{item.marks === null ? <span className="font-normal text-muted">Not marked</span> : `${item.marks} / ${item.max_marks}`}</span>
              </li>
            ))}
          </ul>
        </Tile>
      </Reveal>
    </div>
  );
}

/** Study time the student recorded in focus mode. No one else can open it. */
function StudyTile() {
  const { data, reload } = useAsync(() => api.get<{ days: Array<{ date: string; seconds: number }> }>('/focus/summary'), []);
  const days = data?.days ?? [];
  const total = days.reduce((sum, day) => sum + day.seconds, 0);
  const most = Math.max(1, ...days.map((day) => day.seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.round((total % 3600) / 60);

  async function clear() {
    if (!(await confirmAction({ title: 'Delete your study time?', body: 'Every focus session is removed. This cannot be undone.', action: 'Delete', danger: true }))) return;
    await api.del('/focus');
    reload();
  }

  return (
    <Tile title="Study time" icon={Lamp} tone="amber" to="/focus" className="xl:col-span-12">
      {total ? (
        <div className="grid items-end gap-6 sm:grid-cols-[auto_1fr]">
          <div>
            <p className="text-3xl font-semibold tabular-nums tracking-tight">
              {hours ? `${hours} h ` : ''}
              {minutes} min
            </p>
            <p className="text-sm text-muted">in the last seven days. Only you can see this.</p>
            <button type="button" onClick={() => void clear()} className="mt-2 min-h-10 text-sm text-muted underline-offset-4 hover:text-danger hover:underline">
              Delete my study time
            </button>
          </div>
          <ol className="grid grid-cols-7 gap-2 sm:gap-3">
            {days.map((day) => (
              <li key={day.date} className="text-center" aria-label={`${new Date(`${day.date}T00:00`).toLocaleDateString('en-IN', { weekday: 'long' })}, ${Math.round(day.seconds / 60)} minutes`}>
                <span className="track relative block h-24 overflow-hidden rounded-lg" aria-hidden>
                  <span className="absolute inset-0 rounded-lg bg-linear-to-b from-[#ffcf5c] to-amber-solid transition-transform duration-700" style={{ transform: `translateY(${100 - (day.seconds / most) * 100}%)` }} />
                </span>
                <span className="mt-1.5 block text-xs text-muted" aria-hidden>
                  {new Date(`${day.date}T00:00`).toLocaleDateString('en-IN', { weekday: 'short' })}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <p className="text-sm text-muted">Time from focus sessions appears here. Only you can see it.</p>
      )}
    </Tile>
  );
}
