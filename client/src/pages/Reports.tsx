import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  LoadingBlock,
  PageHeader,
  Select,
  useAsync,
} from '../components/ui';
import { percentTone } from '../lib/format';
import { BCETLogo, INSTITUTION_NAME } from '../components/BCETLogo';

interface Course {
  id: number;
  code: string;
  title: string;
}

export default function ReportsPage() {
  const { user } = useAuth();
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const overview = useAsync(
    () => api.get<{ attendance_by_course: Array<{ course: string; title: string; percent: number | null }> }>('/reports/overview'),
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

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Filtered CSV exports. Every export is written to the audit log."
      />

      {error ? <Alert>{error}</Alert> : null}

      <Card className="mb-6 flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <BCETLogo height={44} />
          <div>
            <p className="text-sm font-semibold text-slate-900">{INSTITUTION_NAME}</p>
            <p className="text-xs text-slate-500">
              SmartLearn · Academic reports · {new Date().toLocaleDateString('en-IN')}
            </p>
          </div>
        </div>
        <Button variant="secondary" className="no-print" onClick={() => window.print()}>
          Print report
        </Button>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader title="Attendance by course" subtitle="Completed sessions" />
          {overview.loading ? <LoadingBlock /> : null}
          {overview.data && overview.data.attendance_by_course.length === 0 ? <EmptyState title="No attendance data yet" /> : null}
          <div className="space-y-3 p-5">
            {(overview.data?.attendance_by_course ?? []).map((row) => (
              <div key={row.course}>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-700">
                    {row.course} · {row.title}
                  </span>
                  <span className={`font-semibold ${percentTone(row.percent)}`}>{row.percent === null ? '—' : `${row.percent}%`}</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${(row.percent ?? 0) >= 85 ? 'bg-emerald-500' : (row.percent ?? 0) >= 75 ? 'bg-amber-500' : 'bg-rose-500'}`}
                    style={{ width: `${Math.min(100, row.percent ?? 0)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Course exports" subtitle="Attendance register and assignment progress." />
            <div className="space-y-3 p-5">
              <Field label="Course">
                <Select value={courseId} onChange={(e) => setCourseId(Number(e.target.value) || '')}>
                  <option value="">Select course</option>
                  {(courses.data?.courses ?? []).map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.code} — {course.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  disabled={!courseId}
                  onClick={() => void download(`/reports/attendancereport?course_id=${courseId}`, `attendance-${courseId}.csv`)}
                >
                  Attendance CSV
                </Button>
                <Button
                  variant="secondary"
                  disabled={!courseId}
                  onClick={() => void download(`/reports/course-report?course_id=${courseId}`, `course-${courseId}-progress.csv`)}
                >
                  Progress CSV
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Department export"
              subtitle={user?.role === 'hod' ? 'Your department only.' : 'Choose a department.'}
            />
            <div className="space-y-3 p-5">
              {user?.role === 'admin' ? (
                <Field label="Department">
                  <Select value={departmentId} onChange={(e) => setDepartmentId(Number(e.target.value) || '')}>
                    <option value="">Select department</option>
                    {(catalog.data?.departments ?? []).map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.code} — {dept.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <Button
                disabled={user?.role === 'admin' && !departmentId}
                onClick={() =>
                  void download(
                    `/reports/department-report${departmentId ? `?department_id=${departmentId}` : ''}`,
                    'department-report.csv',
                  )
                }
              >
                Download department CSV
              </Button>
              <p className="text-xs text-slate-500">
                The department report lists courses, faculty, enrolment, resources, assignments and attendance rate.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
