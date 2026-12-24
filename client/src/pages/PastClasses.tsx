import { ArrowUpRight, LockOpen } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { Reveal, RevealItem } from '../components/motion';
import { BackLink, DeepPanel } from '../components/parts';
import { Alert, EmptyState, LoadingBlock, useAsync } from '../components/ui';
import { useScope } from '../lib/scope';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDate } from '../lib/format';

export interface PastClass {
  course_id: number;
  section_id: number;
  code: string;
  title: string;
  section_label: string;
  closed_at: string;
  reopened_until: string | null;
  reopen_reason: string | null;
  students: number;
  teachers: string | null;
}

/** Finished classes for staff. Reading only. */
export default function PastClassesPage() {
  const { data, loading, error } = useAsync(() => api.get<{ classes: PastClass[] }>('/history'), []);
  const scope = useScope();
  if (loading) return <LoadingBlock label="Opening finished classes" />;
  if (error) return <Alert>{error}</Alert>;
  const classes = (scope.ready ? (data?.classes ?? []) : []).filter((row) => scope.has(row.section_id));
  const sections = [...new Map(classes.map((row) => [row.section_id, row])).values()];
  return (
    <div>
      <h1 className="text-3xl font-semibold">Finished classes</h1>
      <p className="mt-0.5 text-muted">Records of earlier semesters. They can be read, not changed.</p>
      {scope.bar}
      {!classes.length ? (
        <div className="sheet mt-5">
          <EmptyState
            title={data?.classes.length ? 'No finished classes here' : 'No semester has finished yet'}
            description={data?.classes.length ? 'Choose another year or branch.' : 'Classes come here when the administrator finishes a semester.'}
          />
        </div>
      ) : null}
      <div className="mt-5 space-y-8">
        {sections.map((section) => (
          <section key={section.section_id}>
            <h2 className="text-lg font-semibold">{section.section_label}</h2>
            <p className="mb-3 text-sm text-muted">Finished {formatDate(section.closed_at)}</p>
            {section.reopened_until ? (
              <div className="mb-3">
                <Alert tone="amber">
                  Marks and attendance can be corrected until {formatDate(section.reopened_until)}. {section.reopen_reason} These classes are back in your registers and mark lists until then.
                </Alert>
              </div>
            ) : null}
            <Reveal className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {classes
                .filter((row) => row.section_id === section.section_id)
                .map((row) => (
                  <RevealItem key={row.course_id}>
                    <Link to={`/history/${row.section_id}/${row.course_id}`} className="sheet lift flex h-full items-start gap-3 p-5">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold leading-snug">{row.title}</span>
                        <span className="mt-1 block text-xs text-muted">
                          {row.code}, {row.students} {row.students === 1 ? 'student' : 'students'}
                          {row.teachers ? `, ${row.teachers}` : ''}
                        </span>
                      </span>
                      {row.reopened_until ? <LockOpen size={17} className="text-amber-ink" aria-label="Open for corrections" /> : <ArrowUpRight size={17} className="text-muted" aria-hidden />}
                    </Link>
                  </RevealItem>
                ))}
            </Reveal>
          </section>
        ))}
      </div>
    </div>
  );
}

interface PastDetail {
  students: Array<{ id: number; full_name: string; institutional_id: string; marked: number; attended: number; assignment_marks: number | null; exam_marks: number | null }>;
  assignments: Array<{ id: number; title: string; max_marks: number; due_at: string }>;
  exams: Array<{ id: number; exam_type: string; exam_date: string; max_marks: number }>;
  quizzes: Array<{ id: number; title: string; total_marks: number }>;
  classes_held: number;
}

export function PastClassPage() {
  const { section, course } = useParams();
  const { user } = useAuth();
  const list = useAsync(() => api.get<{ classes: PastClass[] }>('/history'), []);
  const { data, loading, error } = useAsync(() => api.get<PastDetail>(`/history/${section}/${course}`), [section, course]);
  if (loading || list.loading) return <LoadingBlock label="Opening the class" />;
  if (error || !data) return <Alert>{error}</Alert>;
  const own = list.data?.classes.find((row) => row.section_id === Number(section) && row.course_id === Number(course));
  const total = (rows: Array<{ max_marks: number }>) => rows.reduce((sum, row) => sum + Number(row.max_marks), 0);
  const student = user?.role === 'student';
  const work = [
    ...data.assignments.map((row) => ({ key: `a${row.id}`, to: `/assignments/${row.id}`, title: row.title, detail: `Assignment, ${row.max_marks} marks, due ${formatDate(row.due_at)}` })),
    ...data.exams.map((row) => ({ key: `e${row.id}`, to: null, title: `${row.exam_type.replace('_', ' ').replace(/^./, (c) => c.toUpperCase())} examination`, detail: `${formatDate(row.exam_date)}, ${row.max_marks} marks` })),
    ...data.quizzes.map((row) => ({ key: `q${row.id}`, to: null, title: row.title, detail: `Quiz, ${row.total_marks} marks` })),
  ];
  return (
    <div>
      <BackLink to="/history">{student ? 'Academic history' : 'Finished classes'}</BackLink>
      <DeepPanel>
        <p className="text-sm text-on-deep">{own?.section_label}</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{own?.title ?? 'Finished class'}</h1>
        <p className="mt-2 text-sm text-on-deep">
          {data.classes_held} {data.classes_held === 1 ? 'class' : 'classes'} held
          {own?.teachers ? `, taught by ${own.teachers}` : ''}
        </p>
      </DeepPanel>
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.4fr_1fr]">
        <section>
          <h2 className="mb-3 text-lg font-semibold">{student ? 'Your record' : 'Students'}</h2>
          <ul className="sheet divide-y divide-rule/70">
            {data.students.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3">
                <Avatar name={row.full_name} />
                <span className="min-w-36 flex-1">
                  <span className="block text-sm font-medium">{row.full_name}</span>
                  <span className="text-xs text-muted">{row.institutional_id}</span>
                </span>
                {[
                  ['Attendance', row.marked ? `${Math.round((row.attended / row.marked) * 100)}%` : '–', `${row.attended} of ${row.marked}`],
                  ['Assignments', row.assignment_marks ?? '–', `of ${total(data.assignments)}`],
                  ['Exams', row.exam_marks ?? '–', `of ${total(data.exams)}`],
                ].map(([label, value, of]) => (
                  <span key={label} className="w-20 text-right">
                    <span className="block text-xs text-muted">{label}</span>
                    <span className="block font-semibold tabular-nums leading-tight">{value}</span>
                    <span className="block text-xs text-muted">{of}</span>
                  </span>
                ))}
              </li>
            ))}
            {!data.students.length ? <li><EmptyState title="No students completed this class" /></li> : null}
          </ul>
        </section>
        <section>
          <h2 className="mb-3 text-lg font-semibold">Work and examinations</h2>
          <ul className="sheet divide-y divide-rule/70">
            {work.map((row) => {
              const text = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{row.title}</span>
                    <span className="text-xs text-muted">{row.detail}</span>
                  </span>
                  {row.to ? <ArrowUpRight size={16} className="text-muted" aria-hidden /> : null}
                </>
              );
              return <li key={row.key}>{row.to ? <Link to={row.to} className="flex items-center gap-3 px-5 py-3 hover:bg-ink/3">{text}</Link> : <span className="flex items-center gap-3 px-5 py-3">{text}</span>}</li>;
            })}
            {!work.length ? <li><EmptyState title="Nothing was set" /></li> : null}
          </ul>
        </section>
      </div>
    </div>
  );
}
