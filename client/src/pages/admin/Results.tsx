import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  LoadingBlock,
  PageHeader,
  Select,
  Stat,
  Table,
  Td,
  Th,
  useAsync,
} from '../../components/ui';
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
  const [studentId, setStudentId] = useState<number | null>(null);
  const [semesterId, setSemesterId] = useState<number | ''>('');

  const students = useAsync(
    () => api.get<{ users: StudentRow[] }>(`/users?role=student${query ? `&q=${encodeURIComponent(query)}` : ''}`),
    [query],
  );
  const sheet = useAsync(
    () =>
      studentId
        ? api.get<Sheet>(`/results/student/${studentId}${semesterId ? `?semester_id=${semesterId}` : ''}`)
        : Promise.resolve(null),
    [studentId, semesterId],
  );

  const selected = (students.data?.users ?? []).find((row) => row.id === studentId);

  return (
    <div>
      <PageHeader
        title="Results"
        description="Look up a student result sheet. Marks are entered and published from the Examinations page."
        actions={
          <Link to="/exams">
            <Button variant="secondary">Examination marks</Button>
          </Link>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[320px_1fr]">
        <Card>
          <CardHeader title="Find a student" subtitle="Search by name, email or roll number." />
          <div className="space-y-3 p-4">
            <Input
              placeholder="Search students"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search students"
            />
            {students.loading ? <LoadingBlock /> : null}
            {students.error ? <Alert>{students.error}</Alert> : null}
            {(students.data?.users ?? []).length === 0 && !students.loading ? (
              <EmptyState title="No students match" />
            ) : (
              <ul className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
                {(students.data?.users ?? []).map((student) => (
                  <li key={student.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setStudentId(student.id);
                        setSemesterId('');
                      }}
                      className={`w-full px-1 py-2 text-left text-sm hover:bg-slate-50 ${
                        student.id === studentId ? 'font-medium text-brand-700' : 'text-slate-700'
                      }`}
                    >
                      <span className="block">{student.full_name}</span>
                      <span className="block text-xs text-slate-500">
                        {student.institutional_id} · {student.department_name ?? '—'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <div className="space-y-4">
          {!studentId ? (
            <Card>
              <EmptyState
                title="Select a student"
                description="The published result sheet appears here. Unpublished examination marks stay hidden."
              />
            </Card>
          ) : null}
          {sheet.loading ? <LoadingBlock /> : null}
          {sheet.error ? <Alert>{sheet.error}</Alert> : null}

          {sheet.data?.selected_semester ? (
            <>
              <Card className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-lg font-semibold text-slate-900">{sheet.data.student.full_name}</p>
                    <p className="text-sm text-slate-600">
                      {sheet.data.student.institutional_id} · {sheet.data.student.email}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {sheet.data.student.department_name ?? '—'} · {sheet.data.student.programme_name ?? '—'}
                    </p>
                  </div>
                  <div className="text-right">
                    <Select
                      value={semesterId || sheet.data.selected_semester.id}
                      onChange={(event) => setSemesterId(Number(event.target.value) || '')}
                      aria-label="Select semester"
                    >
                      {sheet.data.semesters.map((semester) => (
                        <option key={semester.id} value={semester.id}>
                          Semester {semester.number} · {semester.academic_year}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              </Card>

              <div className="grid gap-4 sm:grid-cols-3">
                <Stat
                  label="Recorded total"
                  value={
                    sheet.data.summary?.total_max_marks
                      ? `${sheet.data.summary.total_marks} / ${sheet.data.summary.total_max_marks}`
                      : '—'
                  }
                />
                <Stat
                  label="Percentage"
                  value={sheet.data.summary?.percentage === null || !sheet.data.summary ? '—' : `${sheet.data.summary.percentage}%`}
                />
                <Stat
                  label="Unpublished exams"
                  value={sheet.data.pending_exams}
                  hint="Hidden from the student until published"
                />
              </div>

              <Card>
                <CardHeader title="Course-wise marks" />
                {sheet.data.courses.length === 0 ? (
                  <EmptyState title="No courses in this semester" />
                ) : (
                  <Table className="min-w-[720px]">
                    <thead>
                      <tr>
                        <Th>Course</Th>
                        <Th>Assignments</Th>
                        <Th>Examinations</Th>
                        <Th>Total</Th>
                        <Th>Percentage</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {sheet.data.courses.map((course) => (
                        <tr key={course.course_id}>
                          <Td>
                            <p className="font-medium text-slate-800">{course.code}</p>
                            <p className="text-xs text-slate-500">
                              {course.title} · Section {course.section_name}
                            </p>
                          </Td>
                          <Td className="text-xs">
                            {course.assignments.max_marks
                              ? `${course.assignments.marks} / ${course.assignments.max_marks}`
                              : '—'}
                            <p className="text-slate-500">
                              {course.assignments.submitted} of {course.assignments.count} submitted
                            </p>
                          </Td>
                          <Td className="text-xs">
                            {course.exams.length === 0 ? (
                              <span className="text-slate-400">Not published</span>
                            ) : (
                              <ul className="space-y-0.5">
                                {course.exams.map((exam) => (
                                  <li key={exam.exam_id}>
                                    <span className="capitalize">{exam.exam_type.replace('_', ' ')}</span>:{' '}
                                    <span className="font-medium text-slate-700">
                                      {exam.marks} / {exam.max_marks}
                                    </span>{' '}
                                    <span className="text-slate-400">({formatDate(exam.exam_date)})</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </Td>
                          <Td className="whitespace-nowrap text-sm font-medium">
                            {course.has_marks ? `${course.total_marks} / ${course.total_max_marks}` : '—'}
                          </Td>
                          <Td>
                            {course.percentage === null ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <Badge
                                tone={
                                  course.percentage >= 75 ? 'green' : course.percentage >= 50 ? 'amber' : 'red'
                                }
                              >
                                {course.percentage}%
                              </Badge>
                            )}
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Card>
            </>
          ) : null}

          {selected && sheet.data && !sheet.data.selected_semester ? (
            <Card>
              <EmptyState
                title={`No result records for ${selected.full_name}`}
                description="The student has no enrolments with a semester yet."
              />
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
