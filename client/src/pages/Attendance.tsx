import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Stat,
  Table,
  Td,
  Th,
  useAsync,
} from '../components/ui';
import { formatDate, percentTone } from '../lib/format';

interface Course {
  id: number;
  code: string;
  title: string;
  sections: string[];
}

interface Session {
  id: number;
  course_id: number;
  section_id: number;
  session_date: string;
  start_time: string;
  topic: string | null;
  status: string;
  section_name: string;
  marked: number;
}

interface RosterRow {
  student_id: number;
  full_name: string;
  institutional_id: string;
  status: string | null;
}

type Status = 'present' | 'absent' | 'late' | 'excused';

export default function AttendancePage() {
  const { user } = useAuth();
  if (user?.role === 'student') return <StudentAttendance />;
  if (user?.role === 'hod') return <HodAttendance />;
  return <TeacherAttendance />;
}

function StudentAttendance() {
  const [courseId, setCourseId] = useState<number | ''>('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const limit = 10;
  const { data, loading, error } = useAsync(
    () =>
      api.get<{
        courses: Array<{ id: number; code: string; title: string; eligible: number; present: number; absent: number; late: number; excused: number; percent: number | null }>;
      }>('/attendance/me'),
    [],
  );
  const recordQuery = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (courseId) recordQuery.set('course_id', String(courseId));
  if (statusFilter) recordQuery.set('status', statusFilter);
  if (fromDate) recordQuery.set('from', fromDate);
  if (toDate) recordQuery.set('to', toDate);
  const records = useAsync(
    () =>
      api.get<{
        records: Array<{ id: number; status: string; session_date: string; topic: string | null; code: string; title: string; teacher_name: string }>;
        page: number;
        limit: number;
        total: number;
        total_pages: number;
      }>(`/attendance/me/records?${recordQuery.toString()}`),
    [page, courseId, statusFilter, fromDate, toDate],
  );

  useEffect(() => {
    setPage(1);
  }, [courseId, statusFilter, fromDate, toDate]);

  if (loading) return <LoadingBlock />;
  if (error) return <Alert>{error}</Alert>;

  const rows = data?.courses ?? [];
  const overall =
    rows.reduce((sum, row) => sum + Number(row.present) + Number(row.late), 0) /
    Math.max(1, rows.reduce((sum, row) => sum + Number(row.eligible), 0));
  const overallPercent = Math.round(overall * 1000) / 10;

  return (
    <div>
      <PageHeader title="My attendance" description="Accepted sessions: present and late count as attended." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Overall attendance" value={`${overallPercent}%`} hint="Across all enrolled courses" />
        <Stat label="Sessions attended" value={rows.reduce((sum, row) => sum + Number(row.present), 0)} />
        <Stat label="Late arrivals" value={rows.reduce((sum, row) => sum + Number(row.late), 0)} />
      </div>

      <Card className="mb-6">
        <CardHeader title="Course-wise summary" subtitle="Present + late over eligible sessions" />
        <Table>
          <thead>
            <tr>
              <Th>Course</Th>
              <Th>Eligible</Th>
              <Th>Present</Th>
              <Th>Late</Th>
              <Th>Absent</Th>
              <Th>Excused</Th>
              <Th>Percentage</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <Td>
                  <p className="font-medium text-slate-800">{row.code}</p>
                  <p className="text-xs text-slate-500">{row.title}</p>
                </Td>
                <Td>{row.eligible}</Td>
                <Td>{row.present}</Td>
                <Td>{row.late}</Td>
                <Td>{row.absent}</Td>
                <Td>{row.excused}</Td>
                <Td>
                  <span className={`font-semibold ${percentTone(row.percent)}`}>
                    {row.percent === null ? '—' : `${row.percent}%`}
                  </span>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
        {rows.length === 0 ? <EmptyState title="No attendance records yet" /> : null}
      </Card>

      <Card>
        <CardHeader
          title="Attendance history"
          subtitle={records.data ? `${records.data.total} record(s)` : 'All your marked sessions'}
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void api.download(`/attendance/me/pdf?${recordQuery.toString()}`, 'my-attendance.pdf')}
            >
              Download PDF
            </Button>
          }
        />
        <div className="grid gap-2 border-b border-slate-100 px-5 py-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select value={courseId} onChange={(event) => setCourseId(Number(event.target.value) || '')} aria-label="Filter by course">
            <option value="">All courses</option>
            {rows.map((row) => (
              <option key={row.id} value={row.id}>{row.code}</option>
            ))}
          </Select>
          <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            <option value="present">Present</option>
            <option value="absent">Absent</option>
            <option value="late">Late</option>
            <option value="excused">Excused</option>
          </Select>
          <Input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} aria-label="From date" />
          <Input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} aria-label="To date" />
        </div>
        {records.loading ? <LoadingBlock /> : null}
        {records.error ? <Alert>{records.error}</Alert> : null}
        <Table>
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Course</Th>
              <Th>Topic</Th>
              <Th>Teacher</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {(records.data?.records ?? []).map((row) => (
              <tr key={row.id}>
                <Td className="whitespace-nowrap">{formatDate(row.session_date)}</Td>
                <Td className="text-xs">
                  {row.code} · {row.title}
                </Td>
                <Td className="text-xs">{row.topic || '—'}</Td>
                <Td className="text-xs">{row.teacher_name}</Td>
                <Td>
                  <Badge tone={row.status === 'present' ? 'green' : row.status === 'absent' ? 'red' : row.status === 'late' ? 'amber' : 'blue'}>
                    {row.status}
                  </Badge>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
        {records.data && records.data.records.length === 0 ? <EmptyState title="No records match these filters" /> : null}
        {records.data && records.data.total > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
            <span>
              Page {records.data.page} of {records.data.total_pages} · {records.data.total} record(s)
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={records.data.page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
                Previous
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={records.data.page >= records.data.total_pages}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function HodAttendance() {
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const [courseId, setCourseId] = useState<number | ''>('');
  const history = useAsync(
    () => (courseId ? api.get<{ history: Array<Record<string, string | number>> }>(`/attendance/class-history?course_id=${courseId}`) : Promise.resolve(null)),
    [courseId],
  );

  return (
    <div>
      <PageHeader title="Attendance oversight" description="Review attendance by course across your department." />
      <Card>
        <CardHeader
          title="Class history"
          action={
            <Select value={courseId} onChange={(e) => setCourseId(Number(e.target.value) || '')} aria-label="Select course">
              <option value="">Select a course</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code} — {course.title}
                </option>
              ))}
            </Select>
          }
        />
        {history.loading ? <LoadingBlock /> : null}
        {history.error ? <Alert>{history.error}</Alert> : null}
        {!courseId ? <EmptyState title="Choose a course" description="Attendance summaries appear after you pick a course." /> : null}
        {courseId && history.data ? (
          (history.data.history ?? []).length === 0 ? (
            <EmptyState title="No sessions recorded" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Section</Th>
                  <Th>Topic</Th>
                  <Th>Present</Th>
                  <Th>Late</Th>
                  <Th>Absent</Th>
                </tr>
              </thead>
              <tbody>
                {history.data.history.map((row, index) => (
                  <tr key={index}>
                    <Td className="whitespace-nowrap">{formatDate(String(row.session_date))}</Td>
                    <Td>{String(row.section_name ?? '')}</Td>
                    <Td className="text-xs">{String(row.topic ?? '—')}</Td>
                    <Td>{String(row.present ?? 0)}</Td>
                    <Td>{String(row.late ?? 0)}</Td>
                    <Td>{String(row.absent ?? 0)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )
        ) : null}
      </Card>
    </div>
  );
}

function TeacherAttendance() {
  const [params] = useSearchParams();
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const [courseId, setCourseId] = useState<number | ''>(Number(params.get('course')) || '');
  const [selected, setSelected] = useState<Session | null>(null);
  const [newSessionOpen, setNewSessionOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sessions = useAsync(
    () => (courseId ? api.get<{ sessions: Session[] }>(`/sessions?course_id=${courseId}`) : Promise.resolve(null)),
    [courseId],
  );

  const activeCourse = (courses.data?.courses ?? []).find((course) => course.id === courseId);

  useEffect(() => {
    setSelected(null);
  }, [courseId]);

  return (
    <div>
      <PageHeader
        title="Attendance register"
        description="Only the assigned teacher can record attendance, and only for enrolled students."
        actions={
          <>
            <Select
              value={courseId}
              onChange={(e) => setCourseId(Number(e.target.value) || '')}
              aria-label="Select course"
            >
              <option value="">Select a course</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code} — {course.title}
                </option>
              ))}
            </Select>
            <Button onClick={() => setNewSessionOpen(true)} disabled={!courseId}>
              New session
            </Button>
          </>
        }
      />

      {error ? <Alert>{error}</Alert> : null}
      {message ? <Alert tone="green">{message}</Alert> : null}

      {!courseId ? (
        <Card>
          <EmptyState title="Select a course" description="Pick one of your assigned courses to see its class sessions." />
        </Card>
      ) : sessions.loading ? (
        <LoadingBlock />
      ) : sessions.error ? (
        <Alert>{sessions.error}</Alert>
      ) : (
        <Card>
          <CardHeader
            title={`${activeCourse?.code ?? 'Course'} sessions`}
            subtitle="Open a session to mark or correct attendance. Past marks are audited."
          />
          {(sessions.data?.sessions ?? []).length === 0 ? (
            <EmptyState title="No sessions yet" description="Create the first class session for this course." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Time</Th>
                  <Th>Section</Th>
                  <Th>Topic</Th>
                  <Th>Marked</Th>
                  <Th>Status</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {(sessions.data?.sessions ?? []).map((session) => (
                  <tr key={session.id}>
                    <Td className="whitespace-nowrap">{formatDate(session.session_date)}</Td>
                    <Td className="text-xs">{session.start_time}</Td>
                    <Td className="text-xs">{session.section_name}</Td>
                    <Td className="text-xs">{session.topic || '—'}</Td>
                    <Td className="text-xs">{session.marked}</Td>
                    <Td>
                      <Badge tone={session.status === 'completed' ? 'green' : session.status === 'cancelled' ? 'red' : 'amber'}>
                        {session.status}
                      </Badge>
                    </Td>
                    <Td>
                      <Button size="sm" variant="secondary" onClick={() => setSelected(session)}>
                        {session.marked ? 'Edit' : 'Mark'}
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {selected ? (
        <AttendanceEditor
          session={selected}
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null);
            setMessage('Attendance saved.');
            sessions.reload();
          }}
          onError={(text) => setError(text)}
        />
      ) : null}

      {newSessionOpen && courseId ? (
        <NewSessionModal
          course={activeCourse}
          courseId={courseId}
          onClose={() => setNewSessionOpen(false)}
          onCreated={() => {
            setNewSessionOpen(false);
            setMessage('Session created.');
            sessions.reload();
          }}
          onError={(text) => setError(text)}
        />
      ) : null}
    </div>
  );
}

function NewSessionModal({
  course,
  courseId,
  onClose,
  onCreated,
  onError,
}: {
  course?: Course;
  courseId: number;
  onClose: () => void;
  onCreated: () => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [sectionId, setSectionId] = useState('');
  const catalog = useAsync(
    () => api.get<{ sections: Array<{ id: number; name: string; section_id?: number }> }>('/catalog'),
    [],
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api.post('/sessions', {
        course_id: courseId,
        section_id: Number(sectionId),
        session_date: form.get('session_date'),
        start_time: form.get('start_time'),
        topic: form.get('topic'),
      });
      onCreated();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  return (
    <Modal open onClose={onClose} title={`New session — ${course?.code ?? ''}`}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Section">
          <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)} required>
            <option value="">Select section</option>
            {(catalog.data?.sections ?? []).map((section) => (
              <option key={section.id} value={section.id}>
                {section.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date">
            <Input type="date" name="session_date" defaultValue={today} required />
          </Field>
          <Field label="Start time">
            <Input type="time" name="start_time" defaultValue="10:00" required />
          </Field>
        </div>
        <Field label="Topic (optional)">
          <Input name="topic" placeholder="Unit 3 — attention" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Create session
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AttendanceEditor({
  session,
  onClose,
  onSaved,
  onError,
}: {
  session: Session;
  onClose: () => void;
  onSaved: () => void;
  onError: (message: string) => void;
}) {
  const roster = useAsync(
    () => api.get<{ roster: RosterRow[] }>(`/sessions/${session.id}/roster`),
    [session.id],
  );
  const [marks, setMarks] = useState<Record<number, Status>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!roster.data) return;
    const initial: Record<number, Status> = {};
    roster.data.roster.forEach((row) => {
      initial[row.student_id] = (row.status as Status) ?? 'present';
    });
    setMarks(initial);
  }, [roster.data]);

  async function save() {
    setBusy(true);
    try {
      await api.put(`/sessions/${session.id}`, {
        status: 'completed',
        records: Object.entries(marks).map(([studentId, status]) => ({ student_id: Number(studentId), status })),
      });
      onSaved();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Attendance — ${formatDate(session.session_date)} · Section ${session.section_name}`}
      width="max-w-2xl"
    >
      {roster.loading ? <LoadingBlock /> : null}
      {roster.error ? <Alert>{roster.error}</Alert> : null}
      {roster.data ? (
        <>
          <div className="mb-3 flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const next: Record<number, Status> = {};
                roster.data?.roster.forEach((row) => {
                  next[row.student_id] = 'present';
                });
                setMarks(next);
              }}
            >
              Mark all present
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const next: Record<number, Status> = {};
                roster.data?.roster.forEach((row) => {
                  next[row.student_id] = 'absent';
                });
                setMarks(next);
              }}
            >
              Mark all absent
            </Button>
          </div>
          <div className="space-y-2">
            {roster.data.roster.map((row) => (
              <div key={row.student_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                <div>
                  <p className="text-sm font-medium text-slate-800">{row.full_name}</p>
                  <p className="text-xs text-slate-500">{row.institutional_id}</p>
                </div>
                <div className="flex gap-1" role="group" aria-label={`Attendance for ${row.full_name}`}>
                  {(['present', 'absent', 'late', 'excused'] as Status[]).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setMarks((prev) => ({ ...prev, [row.student_id]: status }))}
                      className={`rounded-md px-2 py-1 text-xs capitalize transition ${
                        marks[row.student_id] === status
                          ? status === 'present'
                            ? 'bg-emerald-600 text-white'
                            : status === 'absent'
                              ? 'bg-rose-600 text-white'
                              : status === 'late'
                                ? 'bg-amber-500 text-white'
                                : 'bg-brand-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => void save()} loading={busy}>
              Save attendance
            </Button>
          </div>
        </>
      ) : null}
    </Modal>
  );
}
