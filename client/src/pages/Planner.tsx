import { ClipboardCheck, RotateCcw, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Gauge } from '../components/charts';
import { Reveal, RevealItem, Segmented } from '../components/motion';
import { Slider } from '../components/parts';
import { IconChip, glow } from '../components/Tile';
import { Alert, Button, EmptyState, Input, LoadingBlock, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { planAttendance, planMarks, show } from '../lib/planner';

interface Data {
  insights: { attendance: { courses: Array<{ id: number; code: string; title: string; eligible: number; attended: number }> } };
  required: number;
  timetable: Array<{ course_id: number }>;
  results: Array<{ course_id: number; total_marks: number; total_max_marks: number }>;
  exams: Array<{ id: number; course_id: number; exam_type: string; exam_date: string; max_marks: number; results_published: boolean }>;
}

async function load(): Promise<Data> {
  const [insights, dash, timetable, results, exams] = await Promise.all([
    api.get<Data['insights']>('/insights/me'),
    api.get<{ attendance_required: number }>('/dashboard'),
    api.get<{ timetable: Data['timetable'] }>('/timetable'),
    api.get<{ courses: Data['results'] }>('/results/me'),
    api.get<{ exams: Data['exams'] }>('/exams'),
  ]);
  return { insights, required: dash.attendance_required, timetable: timetable.timetable, results: results.courses, exams: exams.exams };
}

export default function PlannerPage() {
  const { data, loading, error, reload } = useAsync(load, []);
  const [params, setParams] = useSearchParams();
  if (loading && !data) return <LoadingBlock label="Opening your records" />;
  if (error || !data) {
    return (
      <div className="max-w-xl space-y-3">
        <Alert>Your records could not be opened. {error}</Alert>
        <Button onClick={reload}>Try again</Button>
      </div>
    );
  }
  const courses = data.insights.attendance.courses;
  const course = courses.find((row) => String(row.id) === params.get('course')) ?? courses[0];
  return (
    <div>
      <h1 className="text-3xl font-semibold">What-if planner</h1>
      <p className="mt-0.5 text-muted">Move a slider and see what it does. This is arithmetic, not a prediction, and nothing here is saved or shared.</p>
      {course ? (
        <>
          <div className="mt-4">
            <Segmented id="planner-course" label="Subject" value={String(course.id)} onChange={(id) => setParams({ course: id }, { replace: true })} options={courses.map((row) => ({ id: String(row.id), label: row.title }))} />
          </div>
          <Reveal key={course.id} className="mt-5 grid items-start gap-5 xl:grid-cols-2">
            <AttendancePlanner attended={course.attended} marked={course.eligible} required={data.required} weekly={data.timetable.filter((slot) => slot.course_id === course.id).length} />
            <MarksPlanner
              marks={data.results.find((row) => row.course_id === course.id)?.total_marks ?? 0}
              max={data.results.find((row) => row.course_id === course.id)?.total_max_marks ?? 0}
              exams={data.exams.filter((exam) => exam.course_id === course.id && !exam.results_published)}
            />
          </Reveal>
        </>
      ) : (
        <div className="sheet mt-5">
          <EmptyState title="Nothing to plan yet" description="Start planning once you are enrolled and your first class is marked." />
        </div>
      )}
    </div>
  );
}

/** A slider with the same value as a number field, so dragging is never the only way. */
function Dial({ label, value, max, step = 1, onChange }: { label: string; value: number; max: number; step?: number; onChange: (value: number) => void }) {
  const set = (next: number) => onChange(Math.min(max, Math.max(0, Number.isFinite(next) ? next : 0)));
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{label}</span>
        <span className="flex items-center gap-2 text-sm text-muted">
          <Input type="number" inputMode="decimal" min={0} max={max} step={step} value={value} onChange={(event) => set(Number(event.target.value))} aria-label={label} className="min-h-9! w-20! text-right tabular-nums" />
          of {max}
        </span>
      </div>
      <Slider label={label} min={0} max={max} value={value} valueText={`${value} of ${max}`} onChange={set} />
    </div>
  );
}

function AttendancePlanner({ attended, marked, required, weekly }: { attended: number; marked: number; required: number; weekly: number }) {
  const start = weekly * 4 || 8;
  const [coming, setComing] = useState(start);
  const [going, setGoing] = useState(start);
  const plan = planAttendance(attended, marked, coming, going, required);
  const today = marked ? (attended / marked) * 100 : null;
  const said =
    plan.percent === null
      ? 'Start planning after your first class is marked.'
      : coming === 0
        ? `You are at ${show(plan.percent, required)} today.`
        : `Attend ${going} of the next ${coming} and you finish at ${show(plan.percent, required)}.`;
  const next = plan.reached
    ? plan.need !== null && going > plan.need
      ? `You need ${plan.need} of them to stay at ${required}%.`
      : `That meets the required ${required}%.`
    : plan.need === null
      ? `${required}% is not reachable with ${coming} ${coming === 1 ? 'class' : 'classes'} left. The highest is ${show(plan.best, required)}. Talk to your teacher or department office.`
      : `Attending ${plan.need - going} more brings it to ${required}%.`;

  return (
    <RevealItem className="sheet glow p-6" style={glow(plan.reached ? 'green' : 'orange')}>
      <Heading icon={ClipboardCheck} tone="green" title="Attendance" note={marked ? `${attended} of ${marked} classes so far, ${show(today, required)}` : 'No classes marked yet'}>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setComing(start);
            setGoing(start);
          }}
        >
          <RotateCcw size={15} aria-hidden />
          Reset
        </Button>
      </Heading>
      <Result percent={plan.percent} today={today} target={required} tone="green" said={said} next={next} />
      <div className="mt-6 space-y-3">
        <Dial
          label="Classes still to come"
          value={coming}
          max={60}
          onChange={(value) => {
            const whole = Math.round(value);
            setGoing((now) => (now === coming ? whole : Math.min(now, whole)));
            setComing(whole);
          }}
        />
        <Dial label="Classes you attend" value={going} max={coming} onChange={(value) => setGoing(Math.round(value))} />
      </div>
      <p className="mt-3 text-xs text-muted">
        {weekly ? `Your timetable has ${weekly} ${weekly === 1 ? 'class' : 'classes'} a week, so this starts with the next four weeks.` : 'This subject is not on your timetable, so this starts with 8 classes.'} Late counts as attended.
      </p>
    </RevealItem>
  );
}

function MarksPlanner({ marks, max, exams }: { marks: number; max: number; exams: Data['exams'] }) {
  const [values, setValues] = useState<Record<number, number>>({});
  const [target, setTarget] = useState(75);
  const guess = max ? marks / max : 0.6;
  const markFor = (exam: Data['exams'][number]) => values[exam.id] ?? Math.round(guess * exam.max_marks);
  const plan = planMarks(marks, max, exams.map((exam) => ({ max: exam.max_marks, mark: markFor(exam) })), target);
  const extra = exams.reduce((sum, exam) => sum + exam.max_marks, 0);
  const got = exams.reduce((sum, exam) => sum + markFor(exam), 0);

  return (
    <RevealItem className="sheet glow p-6" style={glow('amber')}>
      <Heading icon={Trophy} tone="amber" title="Marks" note={max ? `${marks} of ${max} so far, ${show((marks / max) * 100)}` : 'No published marks yet'}>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setValues({});
            setTarget(75);
          }}
        >
          <RotateCcw size={15} aria-hidden />
          Reset
        </Button>
      </Heading>
      {exams.length === 0 ? (
        <p className="mt-6 text-muted">There is no exam left to plan. Every published exam for this subject already has marks.</p>
      ) : (
        <>
          <Result
            percent={plan.percent}
            today={max ? (marks / max) * 100 : null}
            tone="amber"
            said={`With ${got} of ${extra} in the coming ${exams.length === 1 ? 'exam' : 'exams'}, your total is ${show(plan.percent)}.`}
            next={plan.need === null ? `${target}% is not reachable with these exams.` : plan.need === 0 ? `You stay above ${target}% whatever you score.` : `You need ${plan.need} of ${extra} to reach ${target}%.`}
          />
          <div className="mt-6 space-y-3">
            {exams.map((exam) => (
              <Dial
                key={exam.id}
                label={`${exam.exam_type.replace('_', ' ').replace(/^./, (letter) => letter.toUpperCase())}, ${new Date(exam.exam_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}${new Date(exam.exam_date) < new Date() ? ' (not released yet)' : ''}`}
                value={markFor(exam)}
                max={exam.max_marks}
                step={0.5}
                onChange={(value) => setValues((all) => ({ ...all, [exam.id]: value }))}
              />
            ))}
            <Dial label="Percentage you want" value={target} max={100} onChange={(value) => setTarget(Math.round(value))} />
          </div>
          <p className="mt-3 text-xs text-muted">Every mark counts the same here. Your college may weigh assignments and exams differently.</p>
        </>
      )}
    </RevealItem>
  );
}

function Heading({ icon, tone, title, note, children }: { icon: typeof Trophy; tone: 'green' | 'amber'; title: string; note: string; children: JSX.Element }) {
  return (
    <div className="flex items-center gap-3">
      <IconChip icon={icon} tone={tone} />
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold leading-tight">{title}</h2>
        <p className="text-xs text-muted">{note}</p>
      </div>
      {children}
    </div>
  );
}

/** Today stays marked in the groove while the arc follows the slider. */
function Result({ percent, today, target, tone, said, next }: { percent: number | null; today: number | null; target?: number; tone: 'green' | 'amber'; said: string; next: string }) {
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(`${said} ${next}`), 700);
    return () => window.clearTimeout(timer);
  }, [said, next]);
  return (
    <div className="sticky top-16 z-10 mt-5 grid items-center gap-5 rounded-2xl well p-4 sm:static sm:grid-cols-[auto_1fr] sm:bg-transparent sm:p-0 sm:shadow-none">
      <Gauge percent={percent === null ? 0 : Math.round(percent * 10) / 10} target={target} mark={today ?? undefined} tone={tone} size={156} live>
        {today === null ? 'planned' : `today ${Math.round(today)}%`}
      </Gauge>
      <div>
        <p className="text-xl font-semibold leading-snug tracking-tight">{said}</p>
        <p className={cn('mt-1.5', target !== undefined && percent !== null && percent < target ? 'text-orange-ink' : 'text-muted')}>{next}</p>
      </div>
      {/* Read once the slider has stopped, not on every step. */}
      <p className="sr-only" role="status">
        {settled}
      </p>
    </div>
  );
}
