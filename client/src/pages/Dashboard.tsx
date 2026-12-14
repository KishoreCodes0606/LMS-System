import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  LoadingBlock,
  Stat,
  Table,
  Td,
  Th,
  useAsync,
} from '../components/ui';
import { DAY_NAMES, formatDate, formatDateTime, percentTone, relativeDue } from '../lib/format';

interface StudentDash {
  role: 'student';
  stats: {
    courses: number;
    attendance_percent: number | null;
    pending_assignments: number;
    materials: number;
    upcoming_quizzes?: number;
    announcements?: number;
  };
  upcoming_quizzes?: Array<{
    id: number;
    title: string;
    end_at: string;
    duration_minutes: number;
    total_marks: number;
    code: string;
    attempt_status: string | null;
    score: number | null;
  }>;
  recent_results?: Array<{
    id: number;
    exam_type: string;
    exam_date: string;
    max_marks: number;
    marks: number | null;
    code: string;
    title: string;
  }>;
  announcements?: Array<{ id: number; title: string; published_at: string; audience: string; course_code: string | null }>;
  upcoming_assignments: Array<{
    id: number;
    title: string;
    due_at: string;
    course_code: string;
    submission_status: string | null;
    marks: number | null;
    max_marks: number;
  }>;
  upcoming_exams: Array<{
    id: number;
    course_code: string;
    course_title: string;
    exam_type: string;
    exam_date: string;
    start_time: string;
    room: string;
  }>;
  today: string;
  day_of_week: number;
  semester: { number: number; academic_year: string } | null;
  today_classes: Array<{
    id: number;
    course_id: number;
    start_time: string;
    end_time: string;
    room: string;
    code: string;
    title: string;
    teacher_name: string;
    section_name: string;
    session_id: number | null;
    session_status: string | null;
    topic: string | null;
    attendance_status: string | null;
  }>;
}

interface TeacherDash {
  role: 'teacher';
  stats: { courses: number; classes: number; pending_submissions: number; draft_quizzes: number };
  today_classes: Array<{ id: number; code: string; title: string; section_name: string; start_time: string; end_time: string; room: string }>;
  sessions_needing_marks: Array<{ id: number; session_date: string; topic: string; code: string }>;
  drafts: Array<{ id: number; title: string; created_at: string; code: string }>;
}

interface HodDash {
  role: 'hod';
  stats: { students: number; faculty: number; courses: number; programmes: number; attendance_percent: number | null };
  courses: Array<{ id: number; code: string; title: string; students: number; teacher: string | null }>;
}

interface AdminDash {
  role: 'admin';
  stats: {
    users: number;
    students: number;
    faculty: number;
    courses: number;
    resources: number;
    indexed_resources: number;
    ai_questions: number;
  };
  recent_audit: Array<{ id: number; action: string; target_type: string; summary: string; created_at: string; actor: string | null }>;
  departments: Array<{ code: string; users: number }>;
}

type Dash = StudentDash | TeacherDash | HodDash | AdminDash;

export default function DashboardPage() {
  const { user } = useAuth();
  const { data, loading, error } = useAsync(() => api.get<Dash>('/dashboard'), []);
  if (!user) return null;
  const greeting = user.full_name.replace(/^(Mr\.|Ms\.|Dr\.|Mrs\.)\s*/i, '').split(' ')[0];

  return (
    <div>
      <div className="mb-6">
        <p className="text-xs font-medium uppercase tracking-wider text-brand-600">
          {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Welcome back, {greeting}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {user.role === 'student'
            ? 'Your courses, work and grounded AI help in one place.'
            : user.role === 'teacher'
              ? 'Your classes, marking queue and course material.'
              : user.role === 'hod'
                ? 'Department activity, attendance trends and reports.'
                : 'Institution configuration, users and audit trail.'}
        </p>
      </div>

      {loading ? <LoadingBlock /> : null}
      {error ? <Card className="p-5 text-sm text-rose-600">{error}</Card> : null}
      {data?.role === 'student' ? <StudentView data={data} /> : null}
      {data?.role === 'teacher' ? <TeacherView data={data} /> : null}
      {data?.role === 'hod' ? <HodView data={data} /> : null}
      {data?.role === 'admin' ? <AdminView data={data} /> : null}
    </div>
  );
}

function StudentView({ data }: { data: StudentDash }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Enrolled courses" value={data.stats.courses} hint="Active semester" />
        <Stat
          label="Attendance"
          value={data.stats.attendance_percent === null ? '—' : `${data.stats.attendance_percent}%`}
          hint={data.stats.attendance_percent !== null && data.stats.attendance_percent < 75 ? 'Below the 75% expectation' : 'Across completed sessions'}
        />
        <Stat label="Assignments due" value={data.stats.pending_assignments} hint="Not submitted yet" />
        <Stat label="Study materials" value={data.stats.materials} hint="Available to you" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Today's classes" value={data.today_classes.length} hint="From the published timetable" />
        <Stat label="Upcoming quizzes" value={data.stats.upcoming_quizzes ?? 0} hint="Open or not yet attempted" />
        <Stat label="Upcoming examinations" value={data.upcoming_exams.length} hint="Next five published" />
        <Stat label="New notices" value={data.stats.announcements ?? 0} hint="Recent announcements" />
      </div>

      <TodayClasses data={data} />

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader
            title="Assignments"
            subtitle="Newest first"
            action={
              <Link to="/assignments" className="text-xs font-medium text-brand-600 hover:underline">
                View all
              </Link>
            }
          />
          {data.upcoming_assignments.length === 0 ? (
            <EmptyState title="No assignments yet" description="Your teachers have not published work for your courses." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Task</Th>
                  <Th>Course</Th>
                  <Th>Due</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {data.upcoming_assignments.map((item) => (
                  <tr key={item.id}>
                    <Td>
                      <Link to={`/assignments/${item.id}`} className="font-medium text-slate-800 hover:text-brand-700">
                        {item.title}
                      </Link>
                    </Td>
                    <Td className="whitespace-nowrap text-xs">{item.course_code}</Td>
                    <Td className="whitespace-nowrap text-xs">
                      {formatDate(item.due_at)}
                      <span className="ml-2 text-slate-400">{relativeDue(item.due_at)}</span>
                    </Td>
                    <Td>
                      {item.submission_status === 'reviewed' ? (
                        <Badge tone="green">Reviewed · {item.marks}/{item.max_marks}</Badge>
                      ) : item.submission_status ? (
                        <Badge tone="blue">{item.submission_status === 'late' ? 'Submitted late' : 'Submitted'}</Badge>
                      ) : (
                        <Badge tone="amber">Not submitted</Badge>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Upcoming examinations" />
            {data.upcoming_exams.length === 0 ? (
              <EmptyState title="No scheduled exams" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.upcoming_exams.map((exam) => (
                  <li key={exam.id} className="flex items-start justify-between gap-3 px-5 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-800">{exam.course_code}</p>
                      <p className="text-xs text-slate-500">{exam.course_title}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm text-slate-700">{formatDate(exam.exam_date)}</p>
                      <p className="text-xs text-slate-500">
                        {exam.start_time} · {exam.room || 'TBA'}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="border-brand-200 bg-gradient-to-br from-brand-50 to-white p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">AI study tutor</p>
            <p className="mt-2 text-sm text-slate-600">
              Ask a question about your course notes. The tutor answers only from approved material and shows the source passages.
            </p>
            <Link
              to="/tutor"
              className="mt-3 inline-flex rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700"
            >
              Open the tutor
            </Link>
          </Card>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader
            title="Upcoming quizzes"
            action={<Link to="/quiz" className="text-xs font-medium text-brand-600 hover:underline">All quizzes</Link>}
          />
          {(data.upcoming_quizzes ?? []).length === 0 ? (
            <EmptyState title="No open quizzes" description="Published quizzes appear here until they close." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {(data.upcoming_quizzes ?? []).map((quiz) => (
                <li key={quiz.id} className="flex items-start justify-between gap-2 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{quiz.title}</p>
                    <p className="text-xs text-slate-500">
                      {quiz.code} · {quiz.duration_minutes} min · closes {formatDate(quiz.end_at)}
                    </p>
                  </div>
                  {quiz.attempt_status ? (
                    <Badge tone="blue">{quiz.attempt_status === 'in_progress' ? 'In progress' : 'Submitted'}</Badge>
                  ) : (
                    <Badge tone="amber">Open</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Latest results"
            action={<Link to="/results" className="text-xs font-medium text-brand-600 hover:underline">Result sheet</Link>}
          />
          {(data.recent_results ?? []).length === 0 ? (
            <EmptyState title="No published results" description="Marks appear after your teacher publishes them." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {(data.recent_results ?? []).map((result) => (
                <li key={result.id} className="flex items-center justify-between gap-2 px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-800">{result.code}</p>
                    <p className="text-xs capitalize text-slate-500">
                      {result.exam_type.replace('_', ' ')} · {formatDate(result.exam_date)}
                    </p>
                  </div>
                  <Badge tone="green">{result.marks ?? '—'} / {result.max_marks}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Announcements"
            action={<Link to="/announcements" className="text-xs font-medium text-brand-600 hover:underline">All notices</Link>}
          />
          {(data.announcements ?? []).length === 0 ? (
            <EmptyState title="No recent notices" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {(data.announcements ?? []).map((notice) => (
                <li key={notice.id} className="px-5 py-3">
                  <p className="text-sm font-medium text-slate-800">{notice.title}</p>
                  <p className="text-xs text-slate-500">
                    {notice.course_code ? `${notice.course_code} · ` : ''}{formatDate(notice.published_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

function TodayClasses({ data }: { data: StudentDash }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const classes = data.today_classes;
  const activeIndex = classes.findIndex((slot) => minutesOf(slot.end_time) >= currentMinutes);

  function stateOf(slot: StudentDash['today_classes'][number]) {
    if (slot.session_status === 'cancelled') return 'cancelled' as const;
    if (slot.session_status === 'completed' || minutesOf(slot.end_time) < currentMinutes) return 'completed' as const;
    if (minutesOf(slot.start_time) <= currentMinutes) return 'ongoing' as const;
    return 'upcoming' as const;
  }

  const dayName = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <Card>
      <CardHeader
        title="Today's classes"
        subtitle={`${dayName}${data.semester ? ` · Semester ${data.semester.number}, ${data.semester.academic_year}` : ''}`}
        action={
          <Link to="/timetable" className="text-xs font-medium text-brand-600 hover:underline">
            Weekly timetable
          </Link>
        }
      />
      {classes.length === 0 ? (
        <EmptyState
          title={data.day_of_week === 0 ? 'No classes on Sunday' : 'No classes today'}
          description="Your class slots come from the published timetable. Check the weekly timetable for the other days."
        />
      ) : (
        <ul className="divide-y divide-slate-100">
          {classes.map((slot, index) => {
            const state = stateOf(slot);
            const isNext = index === activeIndex;
            return (
              <li
                key={slot.id}
                className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3 ${
                  isNext ? 'bg-brand-50/60' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-slate-800">
                      {slot.code} · {slot.title}
                    </p>
                    {isNext ? <Badge tone="purple">Next</Badge> : null}
                    <Badge
                      tone={
                        state === 'cancelled'
                          ? 'red'
                          : state === 'ongoing'
                            ? 'amber'
                            : state === 'completed'
                              ? 'slate'
                              : 'blue'
                      }
                    >
                      {state}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {slot.teacher_name} · {slot.room} · Section {slot.section_name}
                  </p>
                  {slot.topic ? <p className="mt-0.5 text-xs text-slate-400">{slot.topic}</p> : null}
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium text-slate-700">
                    {slot.start_time}–{slot.end_time}
                  </p>
                  <p className="text-xs text-slate-500">
                    {slot.attendance_status
                      ? `Attendance: ${slot.attendance_status}`
                      : state === 'completed'
                        ? 'Attendance not marked'
                        : 'Not marked yet'}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function TeacherView({ data }: { data: TeacherDash }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="My courses" value={data.stats.courses} />
        <Stat label="Assigned classes" value={data.stats.classes} hint="Course + section pairs" />
        <Stat label="Submissions to review" value={data.stats.pending_submissions} hint="Across your assignments" />
        <Stat label="Draft quizzes" value={data.stats.draft_quizzes} hint="Waiting for your approval" />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Today's classes" subtitle={DAY_NAMES[(new Date().getDay() + 6) % 7] ?? 'Sunday'} />
          {data.today_classes.length === 0 ? (
            <EmptyState title="No classes today" description="Check the timetable for the rest of the week." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.today_classes.map((slot) => (
                <li key={slot.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-800">
                      {slot.code} · Section {slot.section_name}
                    </p>
                    <p className="text-xs text-slate-500">{slot.title}</p>
                  </div>
                  <div className="text-right text-xs text-slate-500">
                    <p className="font-medium text-slate-700">
                      {slot.start_time}–{slot.end_time}
                    </p>
                    <p>{slot.room}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Attendance to mark"
            action={
              <Link to="/attendance" className="text-xs font-medium text-brand-600 hover:underline">
                Open attendance
              </Link>
            }
          />
          {data.sessions_needing_marks.length === 0 ? (
            <EmptyState title="Nothing pending" description="All your recent sessions are marked." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.sessions_needing_marks.map((session) => (
                <li key={session.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-800">{session.code}</p>
                    <p className="text-xs text-slate-500">{session.topic || 'Class session'}</p>
                  </div>
                  <Link
                    to={`/attendance?course=${session.code}`}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    {formatDate(session.session_date)}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Quiz drafts for review"
          subtitle="AI-generated questions must be approved by a teacher before class use"
          action={
            <Link to="/quizzes" className="text-xs font-medium text-brand-600 hover:underline">
              AI studio
            </Link>
          }
        />
        {data.drafts.length === 0 ? (
          <EmptyState
            title="No draft quizzes"
            description="Open a course resource and generate a draft quiz from the approved notes."
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.drafts.map((draft) => (
              <li key={draft.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-800">{draft.title}</p>
                  <p className="text-xs text-slate-500">
                    {draft.code} · created {formatDateTime(draft.created_at)}
                  </p>
                </div>
                <Badge tone="purple">Draft</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function HodView({ data }: { data: HodDash }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Department students" value={data.stats.students} />
        <Stat label="Faculty" value={data.stats.faculty} />
        <Stat label="Courses" value={data.stats.courses} hint={`${data.stats.programmes} programme(s)`} />
        <Stat
          label="Attendance rate"
          value={data.stats.attendance_percent === null ? '—' : `${data.stats.attendance_percent}%`}
          hint="All completed sessions"
        />
      </div>

      <Card>
        <CardHeader
          title="Course overview"
          subtitle="Enrolment and assigned faculty"
          action={
            <Link to="/reports" className="text-xs font-medium text-brand-600 hover:underline">
              Department report
            </Link>
          }
        />
        <Table>
          <thead>
            <tr>
              <Th>Course</Th>
              <Th>Title</Th>
              <Th>Students</Th>
              <Th>Faculty</Th>
            </tr>
          </thead>
          <tbody>
            {data.courses.map((course) => (
              <tr key={course.id}>
                <Td className="font-medium text-slate-800">{course.code}</Td>
                <Td>{course.title}</Td>
                <Td>{course.students}</Td>
                <Td className="text-xs">{course.teacher ?? 'Unassigned'}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

function AdminView({ data }: { data: AdminDash }) {
  const cards = [
    ['Users', data.stats.users, `${data.stats.students} students · ${data.stats.faculty} faculty`],
    ['Courses', data.stats.courses, 'Configured in the catalogue'],
    ['Indexed materials', data.stats.indexed_resources, `${data.stats.resources} uploaded in total`],
    ['AI questions', data.stats.ai_questions, 'Logged interactions'],
  ] as const;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value, hint]) => (
          <Stat key={label} label={label} value={value} hint={hint} />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader
            title="Recent audit events"
            action={
              <Link to="/admin/audit" className="text-xs font-medium text-brand-600 hover:underline">
                Full log
              </Link>
            }
          />
          {data.recent_audit.length === 0 ? (
            <EmptyState title="No audit events yet" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.recent_audit.map((event) => (
                <li key={event.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-800">
                      {event.action} · {event.target_type}
                    </p>
                    <span className="text-xs text-slate-400">{formatDateTime(event.created_at)}</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {event.actor ?? 'System'} {event.summary ? `— ${event.summary}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Users by department" />
          <ul className="divide-y divide-slate-100">
            {data.departments.map((dept) => (
              <li key={dept.code} className="flex items-center justify-between px-5 py-3 text-sm">
                <span className="font-medium text-slate-700">{dept.code}</span>
                <span className="text-slate-500">{dept.users} users</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-slate-100 px-5 py-4">
            <Link to="/admin/academic" className="text-xs font-medium text-brand-600 hover:underline">
              Manage academic structure →
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function AttendancePill({ percent }: { percent: number | null }) {
  return <span className={`text-sm font-semibold ${percentTone(percent)}`}>{percent === null ? '—' : `${percent}%`}</span>;
}
