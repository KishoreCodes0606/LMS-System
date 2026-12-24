import { AskCorrection } from '../components/AskCorrection';
import { Download, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AreaTrend, Gauge } from '../components/charts';
import { Reveal, RevealItem, Segmented } from '../components/motion';
import { RegisterStrip } from '../components/RegisterStrip';
import { MARK_LETTER, MARK_STYLE, attendancePlan, attendanceTrend, attended, type Mark } from '../lib/attendance';
import AttendanceRegister from './AttendanceRegister';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useMyClasses } from '../lib/classes';
import { ClassHistory } from '../components/ClassHistory';
import { Alert, Button, EmptyState, LoadingBlock, Select, cn, useAsync } from '../components/ui';
import { formatDate } from '../lib/format';

interface Course {
  id: number;
  code: string;
  title: string;
  sections: string[];
}

export default function AttendancePage() {
  const { user } = useAuth();
  if (user?.role === 'student') return <StudentAttendance />;
  if (user?.role === 'hod') return <HodWithClasses />;
  return <AttendanceRegister />;
}

interface CourseAttendance {
  course_id: number;
  code: string;
  title: string;
  marks: Array<{ date: string; status: string }>;
}

function StudentAttendance() {
  const [courseId, setCourseId] = useState('all');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const overview = useAsync(() => api.get<{ attendance: CourseAttendance[]; attendance_required: number }>('/dashboard'), []);
  const query = new URLSearchParams({ page: String(page), limit: '10' });
  if (courseId !== 'all') query.set('course_id', courseId);
  if (status) query.set('status', status);
  const records = useAsync(
    () =>
      api.get<{
        records: Array<{ id: number; status: Mark; session_date: string; topic: string | null; title: string; teacher_name: string }>;
        page: number;
        total: number;
        total_pages: number;
      }>(`/attendance/me/records?${query.toString()}`),
    [page, courseId, status],
  );

  if (overview.loading) return <LoadingBlock label="Opening your attendance" />;
  if (overview.error || !overview.data) return <Alert>{overview.error}</Alert>;

  const required = overview.data.attendance_required;
  const courses = overview.data.attendance;
  const chosen = courses.find((course) => String(course.course_id) === courseId);
  const marks = chosen ? chosen.marks : courses.flatMap((course) => course.marks);
  const present = attended(marks);
  const percent = marks.length ? Math.round((present / marks.length) * 100) : 0;
  const trend = attendanceTrend(marks);
  const counts = (Object.keys(MARK_LETTER) as Mark[]).map((mark) => ({ mark, count: marks.filter((row) => row.status === mark).length }));

  function choose(id: string) {
    setCourseId(id);
    setPage(1);
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold">Attendance</h1>
        <span className="flex flex-wrap gap-2">
          <Link to={`/planner${chosen ? `?course=${chosen.course_id}` : ''}`} className="btn btn-plain inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-medium">
            <SlidersHorizontal size={17} aria-hidden />
            Plan ahead
          </Link>
          <Button variant="secondary" onClick={() => void api.download(`/attendance/me/pdf?${query.toString()}`, 'my-attendance.pdf')}>
            <Download size={17} aria-hidden />
            Download PDF
          </Button>
        </span>
      </div>
      <div className="mt-4">
        <Segmented id="course-pill" label="Subject" value={courseId} onChange={choose} options={[{ id: 'all', label: 'All subjects' }, ...courses.map((course) => ({ id: String(course.course_id), label: course.title }))]} />
      </div>

      {marks.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title="No classes marked yet" description="Your attendance appears here after the first class is marked." />
        </div>
      ) : (
        <Reveal className="mt-5 grid gap-5 xl:grid-cols-12">
          <RevealItem className="deep aurora grid items-center gap-6 rounded-3xl p-6 shadow-float sm:grid-cols-[auto_1fr] xl:col-span-5">
            <div className="rounded-3xl bg-sheet p-3 text-ink shadow-lift">
              <Gauge percent={percent} target={required} size={170}>
                {present} of {marks.length}
              </Gauge>
            </div>
            <div>
              <p className="text-2xl font-semibold leading-tight tracking-tight">{attendancePlan(present, marks.length, required)}</p>
              <p className="mt-2 text-sm text-on-deep">{chosen ? chosen.title : 'Across all your subjects'}. Present and late both count.</p>
            </div>
          </RevealItem>
          <RevealItem className="sheet p-5 xl:col-span-7">
            <h2 className="font-semibold">How it has moved</h2>
            <p className="mb-3 text-xs text-muted">Your running percentage after each class. The dashed line is the required {required}%.</p>
            <AreaTrend key={courseId} name="Running attendance" points={trend} target={required} tone={percent < required ? 'orange' : 'green'} height={170} />
          </RevealItem>

          <RevealItem className="sheet p-5 xl:col-span-12">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">Class by class</h2>
              <ul className="flex flex-wrap gap-4 text-xs text-muted">
                {counts.map(({ mark, count }) => (
                  <li key={mark} className="flex items-center gap-2">
                    <span className={cn('grid h-5 w-5 place-items-center rounded-md font-semibold', MARK_STYLE[mark])} aria-hidden>
                      {MARK_LETTER[mark]}
                    </span>
                    {count} {mark}
                  </li>
                ))}
              </ul>
            </div>
            <ul className="space-y-4">
              {(chosen ? [chosen] : courses).map((course) => (
                <li key={course.course_id} className="grid gap-2 sm:grid-cols-[13rem_1fr] sm:items-center">
                  <span className="truncate text-sm font-medium">{course.title}</span>
                  <RegisterStrip marks={course.marks} />
                </li>
              ))}
            </ul>
          </RevealItem>

          <RevealItem className="sheet p-5 xl:col-span-12">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">History</h2>
              <Select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
                aria-label="Show"
                className="w-auto!"
              >
                <option value="">Every class</option>
                <option value="absent">Absent</option>
                <option value="late">Late</option>
                <option value="excused">Excused</option>
                <option value="present">Present</option>
              </Select>
            </div>
            {records.error ? <Alert>{records.error}</Alert> : null}
            {records.data?.records.length === 0 ? <p className="py-6 text-center text-sm text-muted">No classes match.</p> : null}
            <ul className={cn('grid gap-x-8 transition-opacity md:grid-cols-2', records.loading && 'opacity-50')}>
              {(records.data?.records ?? []).map((row) => (
                <li key={row.id} className="flex items-center gap-4 border-b border-rule/70 py-3">
                  <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg text-sm font-semibold', MARK_STYLE[row.status])} title={row.status}>
                    <span aria-hidden>{MARK_LETTER[row.status]}</span>
                    <span className="sr-only">{row.status}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{row.title}</span>
                    <span className="block truncate text-xs text-muted">{row.topic || row.teacher_name}</span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted">{formatDate(row.session_date)}</span>
                  <AskCorrection compact kind="attendance" of={row.id} record={`${row.title}, ${formatDate(row.session_date)}`} value={row.status} />
                </li>
              ))}
            </ul>
            {records.data && records.data.total_pages > 1 ? (
              <div className="mt-4 flex items-center justify-between text-xs text-muted">
                <span>
                  Page {records.data.page} of {records.data.total_pages}
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    Newer
                  </Button>
                  <Button size="sm" variant="secondary" disabled={page >= records.data.total_pages} onClick={() => setPage(page + 1)}>
                    Older
                  </Button>
                </span>
              </div>
            ) : null}
          </RevealItem>
        </Reveal>
      )}
    </div>
  );
}

/** An HOD who teaches gets the same register as a teacher, next to the view of the department. */
function HodWithClasses() {
  const mine = useMyClasses();
  const [params] = useSearchParams();
  const [view, setView] = useState<'mine' | 'all'>(params.get('course') ? 'mine' : 'all');
  if (mine.loading) return <LoadingBlock label="Opening attendance" />;
  if (!mine.classes.some((row) => row.teaches)) return <HodAttendance />;
  return (
    <div>
      <div className="mb-5">
        <Segmented id="hod-attendance" label="Whose classes" value={view} onChange={setView} options={[{ id: 'mine', label: 'My classes' }, { id: 'all', label: 'Department' }]} />
      </div>
      {view === 'mine' ? <AttendanceRegister /> : <HodAttendance />}
    </div>
  );
}

function HodAttendance() {
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const [chosen, setChosen] = useState<number | null>(null);
  const courseId = chosen ?? courses.data?.courses[0]?.id ?? null;
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Attendance</h1>
          <p className="mt-0.5 text-muted">Every subject in your department, class by class.</p>
        </div>
        <Select value={courseId ?? ''} onChange={(event) => setChosen(Number(event.target.value))} aria-label="Subject" className="sm:w-72">
          {(courses.data?.courses ?? []).map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
        </Select>
      </div>
      {courses.error ? <Alert>{courses.error}</Alert> : null}
      <div className="mt-5">{courseId ? <ClassHistory key={courseId} courseId={courseId} /> : null}</div>
    </div>
  );
}
