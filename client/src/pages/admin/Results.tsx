import { FileClock } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar } from '../../components/Avatar';
import { Gauge, Meter } from '../../components/charts';
import { Reveal, RevealItem } from '../../components/motion';
import { SearchField } from '../../components/parts';
import { Alert, Button, EmptyState, LoadingBlock, Select, cn, useAsync } from '../../components/ui';
import { useScope } from '../../lib/scope';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';

interface StudentRow {
  id: number;
  full_name: string;
  email: string;
  institutional_id: string;
  department_name: string | null;
  status: string;
}

interface CourseResult {
  course_id: number;
  code: string;
  title: string;
  section_name: string;
  assignments: { marks: number; max_marks: number; submitted: number; count: number };
  exams: Array<{ exam_id: number; exam_type: string; exam_date: string; marks: number | null; max_marks: number }>;
  total_marks: number;
  total_max_marks: number;
  percentage: number | null;
  has_marks: boolean;
}

interface Sheet {
  student: {
    full_name: string;
    institutional_id: string;
    email: string;
    department_name: string | null;
    programme_name: string | null;
    semester_number: number | null;
    academic_year: string | null;
  };
  semesters: Array<{ id: number; number: number; academic_year: string }>;
  selected_semester: { id: number; number: number; academic_year: string } | null;
  courses: CourseResult[];
  summary: { total_marks: number; total_max_marks: number; percentage: number | null; status: string } | null;
  pending_exams: number;
}

export default function AdminResultsPage() {
  const [query, setQuery] = useState('');
  const scope = useScope();
  const [studentId, setStudentId] = useState<number | null>(null);
  const [semesterId, setSemesterId] = useState<number | ''>('');

  const students = useAsync(
    () => api.get<{ users: StudentRow[]; total: number }>(`/users?limit=200&role=student${query ? `&q=${encodeURIComponent(query)}` : scope.people}`),
    [query, scope.people],
  );
  const sheet = useAsync(
    () =>
      studentId
        ? api.get<Sheet>(`/results/student/${studentId}${semesterId ? `?semester_id=${semesterId}` : ''}`)
        : Promise.resolve(null),
    [studentId, semesterId],
  );

  const data = sheet.data;
  const semester = data?.selected_semester;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Results</h1>
          <p className="mt-0.5 text-muted">Published marks, one student at a time.</p>
        </div>
        <Link to="/exams">
          <Button variant="secondary">Enter exam marks</Button>
        </Link>
      </div>

      {query ? null : scope.bar}
      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[19rem_1fr]">
        <section className="sheet p-3 xl:sticky xl:top-20" aria-label="Students">
          <SearchField aria-label="Search students" placeholder="Name or roll number" value={query} onChange={(event) => setQuery(event.target.value)} />
          {students.error ? <Alert>{students.error}</Alert> : null}
          {students.data?.users.length === 0 ? <p className="p-4 text-center text-sm text-muted">No student matches.</p> : null}
          <ul className="mt-2 max-h-64 overflow-y-auto xl:max-h-[62vh]">
            {(students.data?.users ?? []).map((student) => (
              <li key={student.id}>
                <button
                  type="button"
                  aria-pressed={student.id === studentId}
                  onClick={() => {
                    setStudentId(student.id);
                    setSemesterId('');
                  }}
                  className={cn('flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition', student.id === studentId ? 'bg-blue-soft text-blue-ink' : 'hover:bg-slate-50')}
                >
                  <Avatar name={student.full_name} className="h-9 w-9" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{student.full_name}</span>
                    <span className="block truncate text-xs text-muted">{student.institutional_id}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {students.data && students.data.users.length < students.data.total ? <p className="p-3 text-center text-xs text-muted">The first {students.data.users.length} of {students.data.total}. Choose a section or type a name.</p> : null}
        </section>

        <div className={cn('min-w-0 transition-opacity', sheet.loading && data && 'opacity-60')}>
          {!studentId ? (
            <div className="sheet">
              <EmptyState title="Choose a student" description="Their published result sheet opens here." />
            </div>
          ) : null}
          {sheet.loading && !data ? <LoadingBlock /> : null}
          {sheet.error ? <Alert>{sheet.error}</Alert> : null}
          {data && !semester ? (
            <div className="sheet">
              <EmptyState title={`No results for ${data.student.full_name}`} description="They are not enrolled in a semester yet." />
            </div>
          ) : null}

          {data && semester ? (
            <Reveal key={`${studentId}-${semester.id}`} className="space-y-5">
              <RevealItem className="deep aurora flex flex-wrap items-center gap-7 rounded-3xl p-6 shadow-float sm:p-7">
                <div className="rounded-3xl bg-sheet p-3 text-ink shadow-lift">
                  <Gauge percent={Math.round(data.summary?.percentage ?? 0)} tone="amber" size={150}>
                    {data.summary?.total_max_marks ? `${data.summary.total_marks} of ${data.summary.total_max_marks}` : 'No marks'}
                  </Gauge>
                </div>
                <div className="min-w-52 flex-1">
                  <h2 className="text-3xl font-semibold leading-tight tracking-tight">{data.student.full_name}</h2>
                  <p className="mt-1 text-on-deep">
                    {[data.student.institutional_id, data.student.programme_name, data.student.department_name].filter(Boolean).join(', ')}
                  </p>
                  {data.pending_exams ? (
                    <p className="mt-3 flex items-center gap-2 text-sm text-[#ffcf5c]">
                      <FileClock size={16} aria-hidden />
                      {data.pending_exams} {data.pending_exams === 1 ? 'exam is' : 'exams are'} not published yet
                    </p>
                  ) : null}
                  <Select value={semesterId || semester.id} onChange={(event) => setSemesterId(Number(event.target.value) || '')} aria-label="Semester" className="mt-4 text-ink sm:w-60">
                    {data.semesters.map((row) => (
                      <option key={row.id} value={row.id}>
                        Semester {row.number}, {row.academic_year}
                      </option>
                    ))}
                  </Select>
                </div>
              </RevealItem>
              <div className="grid gap-4 md:grid-cols-2">
                {data.courses.map((course) => (
                  <RevealItem key={course.course_id} className="sheet p-5">
                    <p className="flex items-start justify-between gap-3">
                      <span>
                        <span className="block font-medium leading-snug">{course.title}</span>
                        <span className="text-xs text-muted">
                          {course.code}, section {course.section_name}
                        </span>
                      </span>
                      <span className="text-xl font-semibold tabular-nums">{course.percentage === null ? '–' : `${course.percentage}%`}</span>
                    </p>
                    <Meter percent={course.percentage ?? 0} tone="amber" className="mt-3" />
                    <dl className="mt-4 space-y-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted">
                          Assignments ({course.assignments.submitted} of {course.assignments.count} handed in)
                        </dt>
                        <dd className="shrink-0 font-medium tabular-nums">{course.assignments.max_marks ? `${course.assignments.marks} / ${course.assignments.max_marks}` : 'Not marked'}</dd>
                      </div>
                      {course.exams.map((exam) => (
                        <div key={exam.exam_id} className="flex justify-between gap-3">
                          <dt className="text-muted first-letter:uppercase">
                            {exam.exam_type.replace('_', ' ')}, {formatDate(exam.exam_date)}
                          </dt>
                          <dd className="shrink-0 font-medium tabular-nums">
                            {exam.marks ?? '–'} / {exam.max_marks}
                          </dd>
                        </div>
                      ))}
                      {course.exams.length === 0 ? <p className="text-muted">No published exams</p> : null}
                    </dl>
                  </RevealItem>
                ))}
              </div>
            </Reveal>
          ) : null}
        </div>
      </div>
    </div>
  );
}
