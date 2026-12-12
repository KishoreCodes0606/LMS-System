import { Link } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { Badge, Card, EmptyState, Input, LoadingBlock, PageHeader, useAsync } from '../components/ui';
import { percentTone } from '../lib/format';

interface Course {
  id: number;
  code: string;
  title: string;
  description: string | null;
  credits: number;
  semester_number: number;
  department_code: string;
  teachers: string[];
  sections: string[];
  attendance: { percent: number | null; present: number; eligible: number } | null;
}

export default function CoursesPage() {
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const { data, loading, error } = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const courses = (data?.courses ?? []).filter((course) =>
    `${course.code} ${course.title} ${course.teachers.join(' ')}`.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div>
      <PageHeader
        title="Courses"
        description={
          user?.role === 'student'
            ? 'Courses you are enrolled in for the active semester.'
            : user?.role === 'teacher'
              ? 'Courses assigned to you by the department.'
              : 'Course catalogue for your scope of access.'
        }
        actions={
          <Input
            placeholder="Search code, title or teacher"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-64"
            aria-label="Search courses"
          />
        }
      />

      {loading ? <LoadingBlock /> : null}
      {error ? <Card className="p-5 text-sm text-rose-600">{error}</Card> : null}
      {!loading && !error && courses.length === 0 ? (
        <Card>
          <EmptyState
            title="No courses found"
            description="Enrolments or faculty assignments create the course list. Ask an administrator to configure them."
          />
        </Card>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {courses.map((course) => (
          <Link
            key={course.id}
            to={`/courses/${course.id}`}
            className="group flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{course.code}</p>
                <h2 className="mt-1 text-base font-semibold leading-snug text-slate-900 group-hover:text-brand-700">
                  {course.title}
                </h2>
              </div>
              <Badge tone="slate">{course.credits} cr</Badge>
            </div>
            <p className="mt-2 line-clamp-2 text-sm text-slate-500">{course.description || 'No description yet.'}</p>
            <div className="mt-4 flex flex-wrap gap-1.5 text-[11px] text-slate-500">
              <span className="rounded-full bg-slate-100 px-2 py-0.5">Sem {course.semester_number}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5">{course.department_code}</span>
              {course.sections.map((section) => (
                <span key={section} className="rounded-full bg-slate-100 px-2 py-0.5">
                  Section {section}
                </span>
              ))}
            </div>
            <div className="mt-4 flex items-end justify-between gap-3 border-t border-slate-100 pt-3">
              <p className="truncate text-xs text-slate-500">{course.teachers.join(', ') || 'Faculty not assigned'}</p>
              {course.attendance ? (
                <p className={`whitespace-nowrap text-xs font-semibold ${percentTone(course.attendance.percent)}`}>
                  {course.attendance.percent === null ? 'No sessions' : `${course.attendance.percent}% attendance`}
                </p>
              ) : null}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
