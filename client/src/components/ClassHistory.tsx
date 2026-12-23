import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useMyClasses } from '../lib/classes';
import { formatDate } from '../lib/format';
import { AreaTrend } from './charts';
import { Alert, Badge, EmptyState, LoadingBlock, useAsync } from './ui';

/** Attendance of a course, class by class, for staff. */
export function ClassHistory({ courseId }: { courseId: number }) {
  const mine = useMyClasses();
  const history = useAsync(
    () => api.get<{ history: Array<{ id: number; session_date: string; topic: string | null; status: string; section_name: string; present: number; late: number; absent: number; marked: number }> }>(`/attendance/class-history?course_id=${courseId}`),
    [courseId],
  );
  if (history.loading) return <LoadingBlock />;
  if (history.error) return <Alert>{history.error}</Alert>;
  const rows = history.data?.history ?? [];
  const held = rows.filter((row) => Number(row.marked));
  const share = (row: (typeof rows)[number]) => Math.round(((Number(row.present) + Number(row.late)) / Number(row.marked)) * 100);
  const trend = [...held].reverse().map((row) => ({ label: `${new Date(`${row.session_date}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${row.section_name}`, value: share(row) }));
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[1.2fr_1fr]">
      <div className="sheet p-5">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">Class by class</h2>
            <p className="text-xs text-muted">Share of each class that attended. The dashed line is 75%.</p>
          </div>
          {mine.classes.some((row) => row.teaches && row.course_id === courseId) ? (
            <Link to={`/attendance?course=${courseId}`} className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-action">
              Open register
              <ArrowUpRight size={16} aria-hidden />
            </Link>
          ) : null}
        </div>
        {trend.length > 1 ? <AreaTrend name="Attendance by class" points={trend} target={75} tone="green" height={190} /> : <EmptyState title="Not enough classes yet" description="The chart appears after two marked classes." />}
      </div>
      <ul className="sheet max-h-[26rem] divide-y divide-rule/70 overflow-y-auto">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center gap-4 px-5 py-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{row.topic || 'Class'}</span>
              <span className="text-xs text-muted">
                {formatDate(row.session_date)}, section {row.section_name}
              </span>
            </span>
            <span className="text-sm font-semibold tabular-nums">{Number(row.marked) ? `${share(row)}%` : <Badge tone={row.status === 'cancelled' ? 'red' : 'amber'}>{row.status === 'cancelled' ? 'Cancelled' : 'Not marked'}</Badge>}</span>
          </li>
        ))}
        {rows.length === 0 ? <li><EmptyState title="No classes yet" /></li> : null}
      </ul>
    </div>
  );
}
