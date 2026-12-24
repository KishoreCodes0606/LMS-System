import { Download, Printer } from 'lucide-react';
import { useState } from 'react';
import { BCETLogo, INSTITUTION_NAME } from '../components/BCETLogo';
import { Meter } from '../components/charts';
import { DeepPanel } from '../components/parts';
import { glow } from '../components/Tile';
import { Alert, Button, EmptyState, LoadingBlock, Select, cn, useAsync } from '../components/ui';
import { useScope } from '../lib/scope';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

interface Course {
  id: number;
  code: string;
  title: string;
  department_id: number;
  semester_number: number;
}

export default function ReportsPage() {
  const { user } = useAuth();
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const overview = useAsync(
    () => api.get<{ attendance_by_course: Array<{ course: string; title: string; percent: number | null; department_id: number; semester_number: number }> }>('/reports/overview'),
    [],
  );
  const catalog = useAsync(
    () => (user?.role === 'admin' ? api.get<{ departments: Array<{ id: number; code: string; name: string }> }>('/catalog') : Promise.resolve(null)),
    [user?.role],
  );
  const [courseId, setCourseId] = useState<number | ''>('');
  const [departmentId, setDepartmentId] = useState<number | ''>('');
  const [error, setError] = useState<string | null>(null);

  async function download(path: string, filename: string) {
    setError(null);
    try {
      await api.download(path, filename);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const scope = useScope();
  const rows = (scope.ready ? (overview.data?.attendance_by_course ?? []) : []).filter(scope.hasSubject).sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101));
  const below = rows.filter((row) => row.percent !== null && row.percent < 75).length;

  return (
    <div>
      <DeepPanel className="flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <span className="grid h-16 place-items-center rounded-2xl bg-white px-2.5">
            <BCETLogo height={44} />
          </span>
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Reports</h1>
            <p className="text-sm text-on-deep">
              {INSTITUTION_NAME}, {new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
            </p>
          </div>
        </div>
        <Button variant="secondary" className="no-print" onClick={() => window.print()}>
          <Printer size={17} aria-hidden />
          Print
        </Button>
      </DeepPanel>
      <div className="no-print">{scope.bar}</div>
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}

      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[1.5fr_1fr]">
        <section className="sheet p-6">
          <h2 className="text-lg font-semibold">Attendance by subject</h2>
          <p className="text-sm text-muted">{rows.length ? (below ? `${below} of ${rows.length} subjects are under 75%. Lowest first.` : 'Every subject is at 75% or above.') : null}</p>
          {overview.loading ? <LoadingBlock /> : null}
          {overview.error ? <Alert>{overview.error}</Alert> : null}
          {overview.data && rows.length === 0 ? <EmptyState title="No attendance yet" /> : null}
          <ul className="mt-5 space-y-5">
            {rows.map((row) => {
              const low = row.percent !== null && row.percent < 75;
              return (
                <li key={row.course}>
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate font-medium">
                      {row.title} <span className="ml-1 text-xs font-normal text-muted">{row.course}</span>
                    </span>
                    <span className={cn('font-semibold tabular-nums', low && 'text-danger')}>{row.percent === null ? 'None yet' : `${row.percent}%`}</span>
                  </p>
                  <Meter percent={row.percent ?? 0} target={75} tone={low ? 'orange' : 'green'} className="mt-2" />
                </li>
              );
            })}
          </ul>
        </section>

        <div className="no-print space-y-5">
          <section className="sheet glow p-6" style={glow('blue')}>
            <h2 className="font-semibold">One subject</h2>
            <div className="mt-4 space-y-3">
              <Select value={courseId} onChange={(event) => setCourseId(Number(event.target.value) || '')} aria-label="Subject">
                <option value="">Choose a subject</option>
                {(courses.data?.courses ?? []).filter(scope.hasSubject).map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </Select>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" disabled={!courseId} onClick={() => void download(`/reports/attendancereport?course_id=${courseId}`, `attendance-${courseId}.csv`)}>
                  <Download size={17} aria-hidden />
                  Attendance
                </Button>
                <Button variant="secondary" disabled={!courseId} onClick={() => void download(`/reports/course-report?course_id=${courseId}`, `subject-${courseId}-progress.csv`)}>
                  <Download size={17} aria-hidden />
                  Assignment progress
                </Button>
              </div>
            </div>
          </section>
          <section className="sheet glow p-6" style={glow('violet')}>
            <h2 className="font-semibold">Whole department</h2>
            <p className="mt-1 text-sm text-muted">Subjects, faculty, enrolment, material, assignments and attendance.</p>
            <div className="mt-4 space-y-3">
              {user?.role === 'admin' ? (
                <Select value={departmentId} onChange={(event) => setDepartmentId(Number(event.target.value) || '')} aria-label="Department">
                  <option value="">Choose a department</option>
                  {(catalog.data?.departments ?? []).map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </Select>
              ) : null}
              <Button
                variant="secondary"
                disabled={user?.role === 'admin' && !departmentId}
                onClick={() => void download(`/reports/department-report${departmentId ? `?department_id=${departmentId}` : ''}`, 'department-report.csv')}
              >
                <Download size={17} aria-hidden />
                Department report
              </Button>
            </div>
          </section>
          <p className="px-1 text-xs text-muted">Files are CSV and open in Excel. Each download is written to the audit log.</p>
        </div>
      </div>
    </div>
  );
}
