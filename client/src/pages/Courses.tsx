import { ArrowUpRight, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Meter } from '../components/charts';
import { Reveal, RevealItem } from '../components/motion';
import { Alert, EmptyState, Input, LoadingBlock, useAsync } from '../components/ui';
import { useMore, useScope } from '../lib/scope';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

interface Course {
  id: number;
  code: string;
  title: string;
  description: string | null;
  credits: number;
  semester_number: number;
  department_id: number;
  department_code: string;
  teachers: string[];
  sections: string[];
  attendance: { percent: number | null; present: number; eligible: number } | null;
}

const INTRO = {
  student: 'Everything you are enrolled in this semester.',
  teacher: 'The classes assigned to you.',
  hod: 'Subjects in your department.',
  admin: 'The whole subject catalogue.',
};

export default function CoursesPage() {
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const { data, loading, error } = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const scope = useScope();
  const all = scope.ready ? (data?.courses ?? []) : [];
  // A search looks through the whole college, whatever is chosen above.
  const matching = all.filter((course) => (query || scope.hasSubject(course)) && `${course.code} ${course.title} ${course.teachers.join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  const more = useMore(matching, `${scope.key}-${query}`, 48);
  const courses = more.rows;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Subjects</h1>
          <p className="mt-0.5 text-muted">{user ? INTRO[user.role] : ''}</p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search size={17} strokeWidth={1.75} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <Input placeholder="Code, title or teacher" value={query} onChange={(event) => setQuery(event.target.value)} className="pl-10" aria-label="Search subjects" />
        </div>
      </div>

      {scope.bar}
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {data && scope.ready && courses.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState
            title={query ? 'No subject matches your search' : 'No subjects yet'}
            description={query ? 'Try the subject code or a teacher\'s name.' : 'Subjects appear here once the office assigns them to you.'}
          />
        </div>
      ) : null}

      {data ? (
        <Reveal className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {courses.map((course) => (
            <RevealItem key={course.id}>
              <Link to={`/subjects/${course.id}`} className="sheet lift group flex h-full flex-col">
                <div className="deep flex min-h-36 flex-col justify-between p-5">
                  {/* The course number is the cover art. */}
                  <span aria-hidden className="absolute -bottom-7 -right-2 select-none text-[7.5rem] font-bold leading-none tracking-tighter text-white/8 transition-transform duration-500 group-hover:-translate-y-2">
                    {course.code.replace(/\D/g, '')}
                  </span>
                  <p className="flex items-center justify-between text-sm text-on-deep">
                    {course.code}
                    <ArrowUpRight size={18} strokeWidth={1.75} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
                  </p>
                  <h2 className="max-w-[85%] text-2xl font-semibold leading-tight tracking-tight">{course.title}</h2>
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <p className="line-clamp-2 text-sm text-muted">{course.description || 'No description yet.'}</p>
                  <p className="mt-3 text-sm">{course.teachers.join(', ') || 'Teacher not assigned'}</p>
                  <div className="mt-auto pt-5">
                    {course.attendance ? (
                      <>
                        <p className="flex justify-between text-xs">
                          <span className="text-muted">
                            {course.attendance.eligible ? `${course.attendance.present} of ${course.attendance.eligible} classes attended` : 'No classes marked yet'}
                          </span>
                          <span className="font-semibold tabular-nums">{course.attendance.percent === null ? '' : `${Math.round(course.attendance.percent)}%`}</span>
                        </p>
                        <Meter percent={course.attendance.percent ?? 0} target={75} tone={(course.attendance.percent ?? 100) < 75 ? 'orange' : 'green'} className="mt-2" />
                      </>
                    ) : (
                      <p className="text-xs text-muted">
                        Semester {course.semester_number}, {course.credits} credits
                        {course.sections.length ? `, section ${course.sections.join(' and ')}` : ''}
                      </p>
                    )}
                  </div>
                </div>
              </Link>
            </RevealItem>
          ))}
        </Reveal>
      ) : null}
      {more.button}
    </div>
  );
}
