import { api } from '../lib/api';
import {
  Alert,
  Badge,
  Card,
  CardHeader,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  useAsync,
} from '../components/ui';
import { formatDate } from '../lib/format';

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

function Bar({ percent, tone }: { percent: number | null; tone?: 'green' | 'amber' | 'red' }) {
  const value = percent ?? 0;
  const colour = tone ?? (value >= 75 ? 'green' : value >= 50 ? 'amber' : 'red');
  const classes = {
    green: 'bg-emerald-500',
    amber: 'bg-amber-500',
    red: 'bg-rose-500',
  }[colour];
  return (
    <div className="h-2 w-full rounded-full bg-slate-100" role="img" aria-label={`${percent ?? 0} percent`}>
      <div className={`h-2 rounded-full ${classes}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

export default function InsightsPage() {
  const { data, loading, error } = useAsync(() => api.get<Insights>('/insights/me'), []);

  if (loading) return <LoadingBlock label="Building your insights…" />;
  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;

  const months = data.attendance.trend;

  return (
    <div className="space-y-6">
      <PageHeader
        title="My learning insights"
        description="A plain summary of your recorded attendance, assignments and marks. Advice here is advisory, not a grade."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Attendance"
          value={data.attendance.percent === null ? '—' : `${data.attendance.percent}%`}
          hint={`${data.attendance.attended} of ${data.attendance.eligible} marked classes`}
        />
        <Stat
          label="Assignment completion"
          value={data.assignments.completion_percent === null ? '—' : `${data.assignments.completion_percent}%`}
          hint={`${data.assignments.submitted} of ${data.assignments.total} submitted`}
        />
        <Stat
          label="Open tasks"
          value={data.assignments.pending + data.assignments.overdue}
          hint={`${data.assignments.pending} open · ${data.assignments.overdue} past due`}
        />
        <Stat
          label="Late submissions"
          value={data.assignments.late}
          hint={`${data.assignments.reviewed} work item(s) reviewed`}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Attendance by course" subtitle="Present and late count as attended." />
          {data.attendance.courses.length === 0 ? (
            <EmptyState title="No attendance records" description="Records appear after your teacher marks a class." />
          ) : (
            <ul className="space-y-4 px-5 py-4">
              {data.attendance.courses.map((course) => (
                <li key={course.id}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-slate-800">
                      {course.code} <span className="text-xs font-normal text-slate-500">{course.title}</span>
                    </span>
                    <span className="tabular-nums text-slate-600">{course.percent === null ? '—' : `${course.percent}%`}</span>
                  </div>
                  <Bar percent={course.percent} />
                  <p className="mt-1 text-xs text-slate-500">
                    {course.attended} attended · {course.absent} absent · {course.late} late · {course.excused} excused
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Attendance trend" subtitle="Last six months of completed sessions." />
          {months.length === 0 ? (
            <EmptyState title="No trend data yet" />
          ) : (
            <div className="px-5 py-4">
              <div className="flex h-40 items-end gap-3">
                {months.map((month) => (
                  <div key={month.month} className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[11px] tabular-nums text-slate-500">
                      {month.percent === null ? '—' : `${month.percent}%`}
                    </span>
                    <div className="flex h-28 w-full items-end rounded bg-slate-50">
                      <div
                        className="w-full rounded bg-brand-500"
                        style={{ height: `${Math.min(100, Math.max(4, month.percent ?? 0))}%` }}
                        aria-hidden
                      />
                    </div>
                    <span className="text-[11px] text-slate-500">{month.month.slice(2)}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Each bar is the share of marked classes you attended in that month.
              </p>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title="Assessment performance" subtitle="Reviewed assignment marks plus published examination marks." />
        {data.assessment.length === 0 ? (
          <EmptyState
            title="No assessment marks yet"
            description="Marks appear after a teacher reviews your submission or publishes an examination result."
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Course</Th>
                <Th>Assignments</Th>
                <Th>Examinations</Th>
                <Th>Combined</Th>
                <Th className="w-40">Progress</Th>
              </tr>
            </thead>
            <tbody>
              {data.assessment.map((row) => (
                <tr key={row.course_id}>
                  <Td className="font-medium text-slate-800">{row.code}</Td>
                  <Td className="text-xs">
                    {row.assignment_max ? `${row.assignment_marks} / ${row.assignment_max}` : '—'}
                  </Td>
                  <Td className="text-xs">{row.exam_max ? `${row.exam_marks} / ${row.exam_max}` : '—'}</Td>
                  <Td className="text-sm font-medium">{row.percent === null ? '—' : `${row.percent}%`}</Td>
                  <Td>
                    <Bar percent={row.percent} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="What you can do next" subtitle="Rule-based advice from your records." />
          <ul className="divide-y divide-slate-100">
            {data.recommendations.map((item, index) => (
              <li key={index} className="px-5 py-3">
                <div className="flex items-center gap-2">
                  <Badge tone={item.tone === 'amber' ? 'amber' : item.tone === 'green' ? 'green' : 'blue'}>
                    {item.tone === 'amber' ? 'Improve' : item.tone === 'green' ? 'On track' : 'Action'}
                  </Badge>
                  <p className="text-sm font-medium text-slate-800">{item.title}</p>
                </div>
                <p className="mt-1 text-sm text-slate-600">{item.detail}</p>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Coming up" subtitle="Open assignments and scheduled examinations." />
          {(data.upcoming.assignments.length === 0 && data.upcoming.exams.length === 0) ? (
            <EmptyState title="Nothing scheduled" description="New work and exam dates appear here." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.upcoming.assignments.map((item) => (
                <li key={`a-${item.id}`} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-800">{item.title}</p>
                    <p className="text-xs text-slate-500">{item.code} · assignment</p>
                  </div>
                  <span className="whitespace-nowrap text-xs text-slate-600">{formatDate(item.due_at)}</span>
                </li>
              ))}
              {data.upcoming.exams.map((exam) => (
                <li key={`e-${exam.id}`} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-800">
                      {exam.code} · <span className="capitalize">{exam.exam_type.replace('_', ' ')}</span>
                    </p>
                    <p className="text-xs text-slate-500">{exam.room || 'Room to be announced'}</p>
                  </div>
                  <span className="whitespace-nowrap text-xs text-slate-600">
                    {formatDate(exam.exam_date)} · {exam.start_time}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title="Recent academic activity" subtitle="Latest submissions and published results." />
        {data.activity.length === 0 ? (
          <EmptyState title="No activity yet" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.activity.map((item, index) => (
              <li key={index} className="flex items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-800">
                    {item.kind === 'exam' ? `${item.code} · ${item.title.replace('_', ' ')} result` : `${item.code} · ${item.title}`}
                  </p>
                  <p className="text-xs text-slate-500">{formatDate(item.at)}</p>
                </div>
                <span className="text-sm text-slate-700">
                  {item.marks === null ? 'Not marked' : `${item.marks} / ${item.max_marks}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="text-xs text-slate-500">
        Built from your own records only. No prediction or comparison with other students is made. Generated{' '}
        {new Date(data.generated_at).toLocaleString('en-IN')}.
      </p>
    </div>
  );
}
