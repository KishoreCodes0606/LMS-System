import {
  BookOpen,
  CircleAlert,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Library,
  MessageCircleQuestion,
  NotebookPen,
  PencilRuler,
  Presentation,
  Table2,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Meter } from '../components/charts';
import { Reveal, RevealItem, Tilt } from '../components/motion';
import { DateChip, Tile } from '../components/Tile';
import { StudentToday, StudentTodayError, type StudentDash } from './StudentToday';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  LoadingBlock,
  Stat,
  Table,
  Td,
  Th,
  useAsync,
} from '../components/ui';
import { formatDateTime, percentTone } from '../lib/format';

interface TeachingDay {
  stats: { courses: number; classes: number; pending_submissions: number; draft_quizzes: number; corrections: number };
  today_classes: Array<{ id: number; code: string; title: string; section_name: string; course_id: number; section_id: number; start_time: string; end_time: string; room: string }>;
  sessions_needing_marks: Array<{ id: number; course_id: number; section_id: number; session_date: string; topic: string; code: string; section_name: string }>;
  drafts: Array<{ id: number; title: string; created_at: string; code: string }>;
}

type TeacherDash = TeachingDay & { role: 'teacher' };

interface Attention {
  sections: Array<{ id: number; label: string; missing: Array<{ kind: string; text: string }> }>;
  more: number;
  unplaced: number;
}

interface HodDash {
  role: 'hod';
  stats: { students: number; faculty: number; courses: number; programmes: number; attendance_percent: number | null };
  courses: Array<{ id: number; code: string; title: string; students: number; teacher: string | null }>;
  teaching: TeachingDay;
  attention: Attention;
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
  attention: Attention;
}

type Dash = StudentDash | TeacherDash | HodDash | AdminDash;

export default function DashboardPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<Dash>('/dashboard'), []);
  if (!user) return null;
  if (user.role === 'student') {
    if (error) return <StudentTodayError message={error} onRetry={reload} />;
    return data?.role === 'student' ? <StudentToday data={data} /> : <LoadingBlock label="Opening today" />;
  }
  const greeting = user.full_name.replace(/^(Mr\.|Ms\.|Dr\.|Mrs\.)\s*/i, '').split(' ')[0];

  return (
    <div>
      {user.role === 'teacher' ? null : (
        <>
          <h1 className="text-3xl font-semibold">Welcome back, {greeting}</h1>
          <p className="mb-5 mt-0.5 text-muted">
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </>
      )}

      {loading ? <LoadingBlock /> : null}
      {error ? <Card className="p-5 text-sm text-rose-600">{error}</Card> : null}
      {data?.role === 'teacher' ? <TeacherView data={data} name={greeting} /> : null}
      {data?.role === 'hod' ? <HodView data={data} /> : null}
      {data?.role === 'admin' ? <AdminView data={data} /> : null}
    </div>
  );
}

/** The most useful next job for a teacher, in order: mark attendance, mark work, approve questions. */
function teacherLead(data: TeachingDay): { title: string; detail: string; to: string; action: string } {
  const session = data.sessions_needing_marks[0];
  if (session) {
    return {
      title: `Mark ${session.code}, section ${session.section_name}`,
      detail: `${new Date(`${session.session_date}T00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}${session.topic ? `. ${session.topic}` : ''}`,
      to: `/attendance?course=${session.course_id}&section=${session.section_id}`,
      action: 'Open register',
    };
  }
  const asked = data.stats.corrections;
  if (asked) {
    return { title: `${asked} ${asked === 1 ? 'student asks' : 'students ask'} for a correction`, detail: 'They say that a mark or an attendance record is wrong.', to: '/corrections', action: 'Answer' };
  }
  const waiting = data.stats.pending_submissions;
  if (waiting) {
    return { title: `${waiting} ${waiting === 1 ? 'submission is' : 'submissions are'} waiting`, detail: 'Students see their marks and feedback as soon as you save them.', to: '/assignments', action: 'Start marking' };
  }
  if (data.drafts.length) {
    return { title: 'Questions are ready for you to check', detail: data.drafts[0].title, to: '/quizzes', action: 'Review drafts' };
  }
  return { title: 'You are up to date', detail: 'Attendance, marking and question drafts are all done.', to: '/timetable', action: 'See the week' };
}

function TeacherView({ data, name }: { data: TeacherDash; name: string }) {
  const lead = teacherLead(data);
  return (
    <Reveal className="space-y-5">
      <RevealItem>
        <Tilt className="deep aurora flex flex-wrap items-end justify-between gap-6 rounded-3xl p-6 shadow-float sm:p-8">
        <div className="min-w-0">
          <h1 className="text-lg font-medium text-on-deep">Welcome back, {name}</h1>
          <p className="mt-10 text-sm font-medium text-[#ffcf5c]">Next for you</p>
          <p className="mt-2 max-w-2xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">{lead.title}</p>
          <p className="mt-3 text-on-deep">{lead.detail}</p>
        </div>
        <Link to={lead.to} className="btn btn-white inline-flex min-h-12 items-center rounded-xl px-7 font-semibold">
          {lead.action}
        </Link>
        </Tilt>
      </RevealItem>

      <RevealItem className="grid gap-4 sm:grid-cols-2 lg:gap-5 xl:grid-cols-4">
        <Stat icon={BookOpen} tone="blue" label="Your subjects" value={data.stats.courses} />
        <Stat icon={Users} tone="sky" label="Your classes" value={data.stats.classes} hint="Counting each section" />
        <Stat icon={NotebookPen} tone="orange" label="Submissions to review" value={data.stats.pending_submissions} hint="Across your assignments" />
        <Stat icon={PencilRuler} tone="violet" label="Question drafts" value={data.stats.draft_quizzes} hint="Waiting for your approval" />
      </RevealItem>

      <div className="grid gap-4 xl:grid-cols-2">
        <ClassesToday classes={data.today_classes} />

        <Tile title="Attendance to mark" icon={ClipboardCheck} tone="green" to="/attendance">
          {data.sessions_needing_marks.length === 0 ? (
            <p className="text-muted">Every class that has been held is marked.</p>
          ) : (
            <ul className="-mx-2">
              {data.sessions_needing_marks.map((session) => (
                <li key={session.id}>
                  <Link
                    to={`/attendance?course=${session.course_id}&section=${session.section_id}`}
                    className="flex items-center gap-4 rounded-xl p-2 hover:bg-slate-50"
                  >
                    <DateChip date={session.session_date} tone="green" />
                    <span className="min-w-0">
                      <span className="block font-medium leading-snug">{session.topic || 'Class'}</span>
                      <span className="block text-xs text-muted">
                        {session.code}, section {session.section_name}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Tile>
      </div>

      <Tile title="Question drafts to approve" icon={PencilRuler} tone="violet" to="/quizzes">
        {data.drafts.length === 0 ? (
          <p className="text-muted">No drafts are waiting. Open a subject material to draft questions from it.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {data.drafts.map((draft) => (
              <li key={draft.id} className="ai-draft px-4 py-3">
                <p className="font-medium leading-snug">{draft.title}</p>
                <p className="text-xs text-muted">
                  {draft.code}, {formatDateTime(draft.created_at)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Tile>
    </Reveal>
  );
}

/** Today's classes, each with the button that starts it. */
function ClassesToday({ classes }: { classes: TeachingDay['today_classes'] }) {
  const navigate = useNavigate();
  const [problem, setProblem] = useState<string | null>(null);
  async function start(slot: TeachingDay['today_classes'][number]) {
    try {
      const { id } = await api.post<{ id: number }>(`/timetable/${slot.id}/class`, { date: new Date().toLocaleDateString('en-CA'), action: 'start' });
      navigate(`/attendance?course=${slot.course_id}&section=${slot.section_id}&session=${id}`);
    } catch (err) {
      setProblem((err as Error).message);
    }
  }
  return (
    <Tile title="Classes today" icon={Table2} tone="blue" to="/timetable">
      {problem ? <div className="mb-3"><Alert>{problem}</Alert></div> : null}
      {classes.length === 0 ? (
        <p className="text-muted">No classes on your timetable today.</p>
      ) : (
        <ul className="space-y-2">
          {classes.map((slot) => (
            <li key={slot.id} className="flex items-center gap-4 rounded-xl bg-ink/[0.035] px-4 py-3">
              <span className="font-semibold tabular-nums">{slot.start_time}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium leading-snug">{slot.title}</span>
                <span className="block text-xs text-muted">
                  Section {slot.section_name}, {slot.room}
                </span>
              </span>
              <Button size="sm" variant="secondary" onClick={() => void start(slot)}>
                Start class
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

/** What keeps a section from being taught, for whoever can fix it. */
function SetupAttention({ attention }: { attention: Attention }) {
  if (!attention.sections.length && !attention.unplaced) return null;
  return (
    <Tile title="To set up" icon={CircleAlert} tone="orange" to="/setup">
      <ul className="-mx-2">
        {attention.sections.map((row) => (
          <li key={row.id}>
            <Link to={`/setup/sections/${row.id}`} className="block rounded-xl px-2 py-2.5 hover:bg-ink/4">
              <span className="block font-medium leading-snug">{row.label}</span>
              <span className="block text-xs text-muted">{row.missing.map((item) => item.text).join('. ')}</span>
            </Link>
          </li>
        ))}
        {attention.unplaced ? (
          <li>
            <Link to="/setup" className="block rounded-xl px-2 py-2.5 font-medium hover:bg-ink/4">
              {attention.unplaced} {attention.unplaced === 1 ? 'student has' : 'students have'} no running section
            </Link>
          </li>
        ) : null}
      </ul>
      {attention.more ? <p className="mt-2 text-xs text-muted">And {attention.more} more sections</p> : null}
    </Tile>
  );
}

function HodView({ data }: { data: HodDash }) {
  const teaches = data.teaching.stats.classes > 0;
  const lead = teacherLead(data.teaching);
  return (
    <Reveal className="space-y-5">
      <SetupAttention attention={data.attention} />
      {teaches ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <ClassesToday classes={data.teaching.today_classes} />
          <Tile title="Your own classes" icon={ClipboardCheck} tone="green">
            <p className="text-xl font-semibold leading-snug">{lead.title}</p>
            <p className="mt-1 text-sm text-muted">{lead.detail}</p>
            <Link to={lead.to} className="btn btn-plain mt-4 inline-flex min-h-11 w-fit items-center rounded-lg px-4 text-sm font-medium">
              {lead.action}
            </Link>
          </Tile>
        </div>
      ) : null}
      <RevealItem className="grid gap-4 sm:grid-cols-2 lg:gap-5 xl:grid-cols-4">
        <Stat icon={GraduationCap} tone="blue" label="Students" value={data.stats.students} />
        <Stat icon={Presentation} tone="orange" label="Faculty" value={data.stats.faculty} />
        <Stat icon={BookOpen} tone="violet" label="Subjects" value={data.stats.courses} hint={`Branches: ${data.stats.programmes}`} />
        <Stat
          icon={ClipboardCheck}
          tone="green"
          label="Attendance rate"
          value={data.stats.attendance_percent === null ? '—' : `${data.stats.attendance_percent}%`}
          hint="Running semesters"
        />
      </RevealItem>

      <Card>
        <CardHeader
          title="Subject overview"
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
              <Th>Subject</Th>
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
                <Td className="text-xs">{course.teacher ?? 'Nobody yet'}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </Reveal>
  );
}

function AdminView({ data }: { data: AdminDash }) {
  const cards = [
    ['Users', data.stats.users, `${data.stats.students} students, ${data.stats.faculty} faculty`, Users, 'sky'],
    ['Subjects', data.stats.courses, 'In the catalogue', BookOpen, 'blue'],
    ['Materials the tutor can read', data.stats.indexed_resources, `Of ${data.stats.resources} uploaded`, Library, 'green'],
    ['Tutor questions', data.stats.ai_questions, 'Asked so far', MessageCircleQuestion, 'violet'],
  ] as const;
  return (
    <Reveal className="space-y-5">
      <SetupAttention attention={data.attention} />
      <RevealItem className="grid gap-4 sm:grid-cols-2 lg:gap-5 xl:grid-cols-4">
        {cards.map(([label, value, hint, icon, tone]) => (
          <Stat key={label} label={label} value={value} hint={hint} icon={icon} tone={tone} />
        ))}
      </RevealItem>
      <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <Tile title="Recent activity" icon={FileText} tone="orange" to="/admin/audit">
          {data.recent_audit.length === 0 ? (
            <p className="text-muted">Nothing has been logged yet.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {data.recent_audit.map((event) => (
                <li key={event.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5">
                  <p className="text-sm">
                    <span className="font-medium">{event.actor ?? 'System'}</span> {event.action.replace(/_/g, ' ')} {event.target_type.replace(/_/g, ' ')}
                    {event.summary ? <span className="block text-xs text-muted">{event.summary}</span> : null}
                  </p>
                  <span className="text-xs text-muted">{formatDateTime(event.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Tile>
        <Tile title="Users by department" icon={Users} tone="sky" to="/admin/academic" className="self-start">
          <ul className="space-y-3">
            {data.departments.map((dept) => (
              <li key={dept.code} title={`${dept.code}: ${dept.users} users`}>
                <p className="flex justify-between text-sm">
                  <span className="font-medium">{dept.code}</span>
                  <span className="tabular-nums">{dept.users}</span>
                </p>
                <Meter percent={(dept.users / Math.max(1, ...data.departments.map((row) => row.users))) * 100} tone="sky" className="mt-1.5" />
              </li>
            ))}
          </ul>
        </Tile>
      </div>
    </Reveal>
  );
}

export function AttendancePill({ percent }: { percent: number | null }) {
  return <span className={`text-sm font-semibold ${percentTone(percent)}`}>{percent === null ? '—' : `${percent}%`}</span>;
}
