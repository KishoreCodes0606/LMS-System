import { useState } from 'react';
import { api } from '../lib/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Select,
  Stat,
  Table,
  Td,
  Th,
  useAsync,
} from '../components/ui';
import { formatDate } from '../lib/format';
import { BCETLogo, INSTITUTION_LOCATION, INSTITUTION_NAME } from '../components/BCETLogo';

interface Semester {
  id: number;
  number: number;
  academic_year: string;
  is_active: boolean;
}

interface ExamMark {
  exam_id: number;
  exam_type: string;
  exam_date: string;
  marks: number | null;
  max_marks: number;
}

interface CourseResult {
  course_id: number;
  code: string;
  title: string;
  credits: number;
  section_name: string;
  assignments: { marks: number; max_marks: number; submitted: number; count: number };
  exams: ExamMark[];
  exam_marks: number;
  exam_max_marks: number;
  total_marks: number;
  total_max_marks: number;
  percentage: number | null;
  has_marks: boolean;
}

interface ResultData {
  student: {
    full_name: string;
    institutional_id: string;
    email: string;
    department_name: string | null;
    programme_name: string | null;
    batch_name: string | null;
    semester_number: number | null;
    academic_year: string | null;
    section_name: string | null;
  };
  semesters: Semester[];
  selected_semester: Semester | null;
  courses: CourseResult[];
  summary: {
    total_marks: number;
    total_max_marks: number;
    percentage: number | null;
    status: string;
  } | null;
  pending_exams: number;
  grading_configured: boolean;
}

const STATUS_LABEL: Record<string, string> = {
  published: 'Published',
  partially_published: 'Partly published',
  pending: 'Awaiting marks',
};

export default function ResultSheetPage() {
  const [semesterId, setSemesterId] = useState<number | ''>('');
  const { data, loading, error } = useAsync(
    () => api.get<ResultData>(`/results/me${semesterId ? `?semester_id=${semesterId}` : ''}`),
    [semesterId],
  );

  const courses = data?.courses ?? [];
  const selected = data?.selected_semester;

  return (
    <div>
      <PageHeader
        title="Result sheet"
        description="Marks recorded by your teachers. Only published examination marks are shown."
        actions={
          <>
            {data && data.semesters.length > 1 ? (
              <Select
                value={semesterId || selected?.id || ''}
                onChange={(event) => setSemesterId(Number(event.target.value) || '')}
                aria-label="Select semester"
              >
                {data.semesters.map((semester) => (
                  <option key={semester.id} value={semester.id}>
                    Semester {semester.number} · {semester.academic_year}
                  </option>
                ))}
              </Select>
            ) : null}
            <Button variant="secondary" onClick={() => window.print()} disabled={!data}>
              Print / save PDF
            </Button>
          </>
        }
      />

      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}

      {data && !selected ? (
        <Card>
          <EmptyState
            title="No result records yet"
            description="Your result sheet appears after you are enrolled in a semester."
          />
        </Card>
      ) : null}

      {data && selected ? (
        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-6">
              <div className="flex items-start gap-4">
                <BCETLogo height={56} />
                <div>
                  <p className="text-sm font-semibold leading-snug text-slate-900">{INSTITUTION_NAME}</p>
                  <p className="text-xs text-slate-600">{INSTITUTION_LOCATION}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    SmartLearn · Result sheet · Semester {selected.number}, {selected.academic_year}
                  </p>
                </div>
              </div>
              <div className="text-right text-xs text-slate-600">
                <p>
                  Semester {selected.number} · {selected.academic_year}
                </p>
                <p>{data.student.department_name ?? '—'}</p>
                <p>{data.student.programme_name ?? '—'}</p>
                <p>
                  Section {data.student.section_name ?? '—'}
                  {data.student.batch_name ? ` · Batch ${data.student.batch_name}` : ''}
                </p>
              </div>
            </div>
            <div className="mt-4 border-t border-slate-200 pt-4">
              <h2 className="text-xl font-semibold text-slate-900">{data.student.full_name}</h2>
              <p className="text-sm text-slate-600">
                {data.student.institutional_id} · {data.student.email}
              </p>
            </div>
          </Card>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Recorded total"
              value={
                data.summary?.total_max_marks
                  ? `${data.summary.total_marks} / ${data.summary.total_max_marks}`
                  : '—'
              }
              hint="Assignments plus published exams"
            />
            <Stat
              label="Percentage"
              value={data.summary?.percentage === null || !data.summary ? '—' : `${data.summary.percentage}%`}
              hint="Of recorded maximum marks"
            />
            <Stat
              label="Result status"
              value={STATUS_LABEL[data.summary?.status ?? 'pending'] ?? 'Awaiting marks'}
              hint={data.pending_exams ? `${data.pending_exams} exam result(s) not published` : 'All published records shown'}
            />
            <Stat label="Courses" value={courses.length} hint={`Semester ${selected.number}`} />
          </div>

          {!data.grading_configured ? (
            <Alert tone="blue">
              Letter grades and pass/fail need the institutional grading scheme. This database has no grading
              configuration, so the sheet shows recorded marks and a percentage only.
            </Alert>
          ) : null}

          <Card>
            <CardHeader
              title="Course-wise marks"
              subtitle="Assignment marks are from reviewed submissions. Examination marks appear after the teacher publishes them."
            />
            {courses.length === 0 ? (
              <EmptyState title="No courses in this semester" />
            ) : (
              <Table className="min-w-[860px]">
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
                  {courses.map((course) => (
                    <tr key={course.course_id}>
                      <Td>
                        <p className="font-medium text-slate-800">{course.code}</p>
                        <p className="text-xs text-slate-500">
                          {course.title} · Section {course.section_name}
                        </p>
                      </Td>
                      <Td className="text-xs">
                        <p className="text-sm font-medium text-slate-700">
                          {course.assignments.max_marks
                            ? `${course.assignments.marks} / ${course.assignments.max_marks}`
                            : '—'}
                        </p>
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
                          <Badge tone={course.percentage >= 75 ? 'green' : course.percentage >= 50 ? 'amber' : 'red'}>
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

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <p>
              Sheet for {data.student.full_name} ({data.student.institutional_id}) · Semester {selected.number},{' '}
              {selected.academic_year}
            </p>
            <p>Generated {new Date().toLocaleString('en-IN')} · SmartLearn prototype</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
