import { BookOpen, GraduationCap, Percent } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Meter } from '../components/charts';
import { Reveal, RevealItem } from '../components/motion';
import { Alert, EmptyState, LoadingBlock, Stat, useAsync } from '../components/ui';
import { api } from '../lib/api';
import type { PastClass } from './PastClasses';

interface HistoryRow {
  code: string;
  title: string;
  credits: number;
  semester: number;
  academic_year: string;
  status: string;
  marks_percent: number | null;
  sessions: number;
}

export default function HistoryPage() {
  const { data, loading, error } = useAsync(() => api.get<{ history: HistoryRow[] }>('/reports/my-history'), []);
  const past = useAsync(() => api.get<{ classes: PastClass[] }>('/history'), []).data?.classes ?? [];
  if (loading) return <LoadingBlock label="Opening your record" />;
  if (error) return <Alert>{error}</Alert>;
  const rows = data?.history ?? [];
  const marked = rows.filter((row) => row.marks_percent !== null);
  const average = marked.length ? marked.reduce((sum, row) => sum + Number(row.marks_percent), 0) / marked.length : null;
  const semesters = [...new Set(rows.map((row) => row.semester))].sort((a, b) => b - a);

  return (
    <div>
      <h1 className="text-3xl font-semibold">Academic history</h1>
      <p className="mt-0.5 text-muted">Every subject you have taken, newest semester first.</p>
      {rows.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title="No records yet" description="Your subjects appear here once you are enrolled." />
        </div>
      ) : (
        <Reveal className="mt-5 space-y-8">
          <RevealItem className="grid gap-4 sm:grid-cols-3 lg:gap-5">
            <Stat icon={BookOpen} tone="blue" label="Subjects" value={rows.length} />
            <Stat icon={GraduationCap} tone="violet" label="Credits" value={rows.reduce((sum, row) => sum + row.credits, 0)} />
            <Stat icon={Percent} tone="amber" label="Average on marked assignments" value={average === null ? 'None yet' : `${average.toFixed(1)}%`} />
          </RevealItem>
          {semesters.map((semester) => {
            const courses = rows.filter((row) => row.semester === semester);
            return (
              <RevealItem key={semester} className="relative pl-8 before:absolute before:bottom-0 before:left-[7px] before:top-3 before:w-px before:bg-ink/15 sm:pl-10">
                <span className="absolute left-0 top-1.5 h-[15px] w-[15px] rounded-full border-4 border-desk bg-action-fill ring-2 ring-action/30" aria-hidden />
                <h2 className="text-lg font-semibold">
                  Semester {semester} <span className="ml-1 text-sm font-normal text-muted">{courses[0].academic_year}</span>
                </h2>
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  {courses.map((row) => (
                    <div key={row.code} className="sheet p-5">
                      <p className="flex items-baseline justify-between gap-3">
                        <span className="font-medium leading-snug">{row.title}</span>
                        <span className="font-semibold tabular-nums">{row.marks_percent === null ? '–' : `${row.marks_percent}%`}</span>
                      </p>
                      <Meter percent={Number(row.marks_percent ?? 0)} tone="amber" className="mt-3" />
                      <p className="mt-2.5 text-xs text-muted">
                        {row.code}, {row.credits} credits, {row.sessions} classes. {row.marks_percent === null ? 'No marked assignments yet' : 'Marked assignments only'}
                      </p>
                    </div>
                  ))}
                </div>
              </RevealItem>
            );
          })}
          {past.length ? (
            <RevealItem>
              <h2 className="text-lg font-semibold">Finished classes</h2>
              <ul className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {past.map((row) => (
                  <li key={`${row.section_id}-${row.course_id}`}>
                    <Link to={`/history/${row.section_id}/${row.course_id}`} className="sheet lift block p-4">
                      <span className="block font-medium leading-snug">{row.title}</span>
                      <span className="text-xs text-muted">{row.section_label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </RevealItem>
          ) : null}
          <p className="text-sm text-muted">
            Exam marks are on your{' '}
            <Link to="/results" className="font-medium text-action underline-offset-4 hover:underline">
              result sheet
            </Link>
            .
          </p>
        </Reveal>
      )}
    </div>
  );
}
