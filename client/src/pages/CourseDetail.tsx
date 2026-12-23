import { useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Table,
  Tabs,
  Td,
  Th,
  useAsync,
} from '../components/ui';
import { formatDate, formatDateTime, percentTone } from '../lib/format';

interface CourseDetail {
  course: {
    id: number;
    code: string;
    title: string;
    description: string | null;
    credits: number;
    semester_number: number;
    department_name: string;
    department_code: string;
  };
  teachers: Array<{ id: number; full_name: string; email: string; section_name: string; section_id: number }>;
  canManage: boolean;
}

interface Resource {
  id: number;
  title: string;
  description: string | null;
  file_name: string;
  size_bytes: number;
  audience: string;
  status: 'pending' | 'indexed' | 'failed';
  index_message: string | null;
  version: number;
  created_at: string;
  uploader: string;
  text_length: number;
}

interface Quiz {
  id: number;
  title: string;
  status: 'draft' | 'approved' | 'rejected';
  created_at: string;
  created_by_name: string;
  questions_json: string;
}

interface RosterStudent {
  id: number;
  full_name: string;
  institutional_id: string;
  email: string;
  section_name: string;
  attended: number;
  marked: number;
  percent: number | null;
}

interface Session {
  id: number;
  session_date: string;
  start_time: string;
  topic: string | null;
  status: string;
  section_name: string;
  marked: number;
}

type Tab = 'overview' | 'materials' | 'students' | 'attendance' | 'quizzes';

export default function CourseDetailPage() {
  const { id } = useParams();
  const courseId = Number(id);
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('overview');
  const detail = useAsync(() => api.get<CourseDetail>(`/courses/${courseId}`), [courseId]);
  const canManage = detail.data?.canManage ?? false;
  const isStaff = user?.role === 'teacher' || user?.role === 'hod' || user?.role === 'admin';

  if (detail.loading) return <LoadingBlock />;
  if (detail.error) return <Card className="p-5 text-sm text-rose-600">{detail.error}</Card>;
  if (!detail.data) return null;
  const { course, teachers } = detail.data;

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'materials', label: 'Study materials' },
    ...(isStaff ? [{ id: 'students' as Tab, label: 'Students' }] : []),
    { id: 'attendance', label: 'Attendance' },
    ...(isStaff ? [{ id: 'quizzes' as Tab, label: 'AI quiz drafts' }] : []),
  ];

  return (
    <div>
      <PageHeader
        back={
          <Link to="/courses" className="mb-3 inline-block text-xs font-medium text-brand-600 hover:underline">
            ← All courses
          </Link>
        }
        title={
          <span className="flex flex-wrap items-center gap-3">
            {course.code}
            <span className="text-lg font-normal text-slate-500">{course.title}</span>
          </span>
        }
        description={`${course.department_name} · Semester ${course.semester_number} · ${course.credits} credits`}
        actions={
          canManage ? (
            <Button variant="secondary" onClick={() => setTab('materials')}>
              Upload material
            </Button>
          ) : null
        }
      />

      <Card className="overflow-hidden">
        <Tabs tabs={tabs} active={tab} onChange={setTab} />
        <div className="p-5">
          {tab === 'overview' ? (
            <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
              <div>
                <h3 className="text-sm font-semibold text-slate-800">About this course</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {course.description || 'No description was added for this course.'}
                </p>
                <div className="mt-6 grid gap-3 sm:grid-cols-3">
                  <Link
                    to="/timetable"
                    className="rounded-lg border border-slate-200 px-4 py-3 text-sm hover:border-brand-300 hover:bg-brand-50/40"
                  >
                    <p className="font-medium text-slate-800">Weekly timetable</p>
                    <p className="text-xs text-slate-500">Class slots and rooms</p>
                  </Link>
                  <Link
                    to="/assignments"
                    className="rounded-lg border border-slate-200 px-4 py-3 text-sm hover:border-brand-300 hover:bg-brand-50/40"
                  >
                    <p className="font-medium text-slate-800">Assignments</p>
                    <p className="text-xs text-slate-500">Tasks and submissions</p>
                  </Link>
                  <Link
                    to={isStaff ? '/quizzes' : '/tutor'}
                    className="rounded-lg border border-slate-200 px-4 py-3 text-sm hover:border-brand-300 hover:bg-brand-50/40"
                  >
                    <p className="font-medium text-slate-800">{isStaff ? 'AI studio' : 'AI tutor'}</p>
                    <p className="text-xs text-slate-500">{isStaff ? 'Draft quizzes from notes' : 'Ask about the notes'}</p>
                  </Link>
                </div>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-800">Teaching team</h3>
                <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {teachers.map((teacher) => (
                    <li key={`${teacher.id}-${teacher.section_id}`} className="flex items-center justify-between gap-2 px-3 py-2.5">
                      <div>
                        <p className="text-sm font-medium text-slate-800">{teacher.full_name}</p>
                        <p className="text-xs text-slate-500">{teacher.email}</p>
                      </div>
                      <Badge tone="blue">Sec {teacher.section_name}</Badge>
                    </li>
                  ))}
                  {teachers.length === 0 ? <li className="px-3 py-3 text-sm text-slate-500">No faculty assigned.</li> : null}
                </ul>
              </div>
            </div>
          ) : null}
          {tab === 'materials' ? <MaterialsTab courseId={courseId} canManage={canManage} /> : null}
          {tab === 'students' && isStaff ? <StudentsTab courseId={courseId} /> : null}
          {tab === 'attendance' ? <AttendanceTab courseId={courseId} canManage={canManage} /> : null}
          {tab === 'quizzes' && isStaff ? <QuizzesTab courseId={courseId} /> : null}
        </div>
      </Card>
    </div>
  );
}

function MaterialsTab({ courseId, canManage }: { courseId: number; canManage: boolean }) {
  const { data, loading, error, reload } = useAsync(
    () => api.get<{ resources: Resource[] }>(`/resources?course_id=${courseId}`),
    [courseId],
  );
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; text: string } | null>(null);
  const [aiOutput, setAiOutput] = useState<{ title: string; body: string } | null>(null);
  const [aiBusy, setAiBusy] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setUploading(true);
    setFormError(null);
    setMessage(null);
    try {
      await api.post('/resources', formData);
      form.reset();
      setMessage('Material uploaded. Indexing for the AI tutor starts in the background.');
      reload();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function openText(resourceId: number, title: string) {
    try {
      const data = await api.get<{ resource: { text_content: string } }>(`/resources/${resourceId}`);
      setPreview({ title, text: data.resource.text_content ?? '' });
    } catch (err) {
      setFormError((err as Error).message);
    }
  }

  async function summarize(resourceId: number, title: string) {
    setAiBusy(resourceId);
    setFormError(null);
    try {
      const data = await api.post<{ summary: string; provider: string }>('/ai/summarize', { resource_id: resourceId });
      setAiOutput({ title: `Summary — ${title}`, body: data.summary + `\n\n(Provider: ${data.provider}. AI output is advisory.)` });
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setAiBusy(null);
    }
  }

  async function draftQuiz(resourceId: number, title: string) {
    setAiBusy(resourceId);
    setFormError(null);
    try {
      await api.post('/ai/quiz', { resource_id: resourceId, count: 5, title: `Draft quiz — ${title}` });
      setMessage('Draft quiz created. Review and approve it in the AI studio.');
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setAiBusy(null);
    }
  }

  async function reindex(resourceId: number) {
    setAiBusy(resourceId);
    try {
      await api.post(`/resources/${resourceId}/reindex`);
      reload();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setAiBusy(null);
    }
  }

  async function remove(resourceId: number) {
    if (!window.confirm('Delete this material? It is removed from the AI index too.')) return;
    try {
      await api.del(`/resources/${resourceId}`);
      reload();
    } catch (err) {
      setFormError((err as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      {formError ? <Alert>{formError}</Alert> : null}
      {message ? <Alert tone="green">{message}</Alert> : null}

      {canManage ? (
        <form onSubmit={upload} className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-4">
          <p className="text-sm font-semibold text-slate-800">Upload approved study material</p>
          <p className="mt-0.5 text-xs text-slate-500">
            PDF, TXT, MD or CSV up to 10 MB. Text is extracted, chunked and indexed for grounded answers.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Title">
              <Input name="title" required minLength={2} placeholder="Unit 4 — Recurrent networks" />
            </Field>
            <Field label="Visible to">
              <Select name="audience" defaultValue="students">
                <option value="students">Students</option>
                <option value="faculty">Faculty only</option>
                <option value="all">Everyone</option>
              </Select>
            </Field>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="File">
              <input
                ref={fileRef}
                type="file"
                name="file"
                accept=".pdf,.txt,.md,.csv"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
            <Field label="Description (optional)">
              <Input name="description" placeholder="Notes used in week 8" />
            </Field>
          </div>
          <input type="hidden" name="course_id" value={courseId} />
          <div className="mt-3">
            <Button type="submit" loading={uploading}>
              Upload and index
            </Button>
          </div>
        </form>
      ) : null}

      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {data && data.resources.length === 0 ? (
        <EmptyState
          title="No study material yet"
          description={canManage ? 'Upload the approved unit notes so students and the tutor can use them.' : 'Your teacher has not uploaded material for this course yet.'}
        />
      ) : null}

      <div className="space-y-3">
        {(data?.resources ?? []).map((resource) => (
          <div key={resource.id} className="rounded-lg border border-slate-200 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-slate-800">{resource.title}</p>
                  <Badge tone={resource.status === 'indexed' ? 'green' : resource.status === 'failed' ? 'red' : 'amber'}>
                    {resource.status === 'indexed' ? 'AI indexed' : resource.status === 'failed' ? 'Index failed' : 'Indexing'}
                  </Badge>
                  <Badge tone={resource.audience === 'students' ? 'blue' : 'purple'}>{resource.audience}</Badge>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {resource.file_name} · {(resource.size_bytes / 1024).toFixed(0)} KB · v{resource.version} · uploaded by{' '}
                  {resource.uploader} on {formatDate(resource.created_at)}
                </p>
                {resource.index_message ? (
                  <p className={`mt-1 text-xs ${resource.status === 'failed' ? 'text-rose-600' : 'text-slate-400'}`}>
                    {resource.index_message}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => void openText(resource.id, resource.title)}>
                  View text
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void api.download(`/resources/${resource.id}/download`, resource.file_name)}
                >
                  Download
                </Button>
                <Button size="sm" variant="secondary" loading={aiBusy === resource.id} onClick={() => void summarize(resource.id, resource.title)}>
                  Summarise
                </Button>
                {canManage ? (
                  <>
                    <Button size="sm" variant="secondary" loading={aiBusy === resource.id} onClick={() => void draftQuiz(resource.id, resource.title)}>
                      Draft quiz
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void reindex(resource.id)}>
                      Reindex
                    </Button>
                    <Button size="sm" variant="ghost" className="text-rose-600" onClick={() => void remove(resource.id)}>
                      Delete
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        ))}
      </div>

      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.title ?? 'Material'} width="max-w-3xl">
        <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-700">{preview?.text}</pre>
      </Modal>
      <Modal open={Boolean(aiOutput)} onClose={() => setAiOutput(null)} title={aiOutput?.title ?? 'AI output'} width="max-w-2xl">
        <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-700">{aiOutput?.body}</pre>
      </Modal>
    </div>
  );
}

function StudentsTab({ courseId }: { courseId: number }) {
  const { data, loading, error } = useAsync(
    () => api.get<{ students: RosterStudent[] }>(`/courses/${courseId}/roster`),
    [courseId],
  );
  if (loading) return <LoadingBlock />;
  if (error) return <Alert>{error}</Alert>;
  if (!data?.students.length) return <EmptyState title="No enrolled students" />;
  return (
    <div>
      <p className="mb-3 text-xs text-slate-500">
        {data.students.length} students · attendance is measured on the classes marked for each student
      </p>
      <Table>
        <thead>
          <tr>
            <Th>Student</Th>
            <Th>Roll number</Th>
            <Th>Section</Th>
            <Th>Attended</Th>
            <Th>Attendance</Th>
          </tr>
        </thead>
        <tbody>
          {data.students.map((student) => (
            <tr key={student.id}>
              <Td className="font-medium text-slate-800">{student.full_name}</Td>
              <Td className="text-xs">{student.institutional_id}</Td>
              <Td className="text-xs">{student.section_name}</Td>
              <Td className="text-xs">
                {student.attended} / {student.marked}
              </Td>
              <Td>
                <span className={`font-semibold ${percentTone(student.percent)}`}>
                  {student.percent === null ? '—' : `${student.percent}%`}
                </span>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

function AttendanceTab({ courseId, canManage }: { courseId: number; canManage: boolean }) {
  const sessions = useAsync(
    () => (canManage ? api.get<{ sessions: Session[] }>(`/sessions?course_id=${courseId}`) : Promise.resolve(null)),
    [courseId, canManage],
  );
  const mine = useAsync(
    () => (canManage ? Promise.resolve(null) : api.get<{ courses: Array<{ id: number; percent: number }> }>('/attendance/me')),
    [canManage],
  );

  if (canManage) {
    if (sessions.loading) return <LoadingBlock />;
    if (sessions.error) return <Alert>{sessions.error}</Alert>;
    const list = sessions.data?.sessions ?? [];
    return (
      <div>
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-sm text-slate-600">Record attendance for each class session.</p>
          <Link
            to={`/attendance?course=${courseId}`}
            className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            Open attendance register
          </Link>
        </div>
        {list.length === 0 ? (
          <EmptyState title="No sessions yet" description="Create a session in the attendance register." />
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
              </tr>
            </thead>
            <tbody>
              {list.map((session) => (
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
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    );
  }

  if (mine.loading) return <LoadingBlock />;
  if (mine.error) return <Alert>{mine.error}</Alert>;
  const course = mine.data?.courses.find((item) => item.id === courseId);
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
        <p className="text-xs uppercase tracking-wide text-slate-500">Your attendance in this course</p>
        <p className={`mt-1 text-3xl font-semibold ${percentTone(course?.percent ?? null)}`}>
          {course?.percent === undefined || course?.percent === null ? '—' : `${course.percent}%`}
        </p>
        <p className="mt-1 text-xs text-slate-500">Late arrivals count as attended. Excused absences are recorded separately.</p>
      </div>
      <Link to="/attendance" className="inline-flex text-sm font-medium text-brand-600 hover:underline">
        View full attendance history →
      </Link>
    </div>
  );
}

function QuizzesTab({ courseId }: { courseId: number }) {
  const { data, loading, error, reload } = useAsync(
    () => api.get<{ quizzes: Quiz[] }>(`/ai/quizzes?course_id=${courseId}`),
    [courseId],
  );
  const [open, setOpen] = useState<Quiz | null>(null);
  const [busy, setBusy] = useState(false);

  async function review(status: 'approved' | 'rejected') {
    if (!open) return;
    setBusy(true);
    try {
      await api.post(`/ai/quizzes/${open.id}/review`, { status });
      setOpen(null);
      reload();
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingBlock />;
  if (error) return <Alert>{error}</Alert>;
  if (!data?.quizzes.length) {
    return (
      <EmptyState
        title="No quiz drafts"
        description="Generate a draft quiz from an indexed study material. Every draft needs teacher approval."
      />
    );
  }

  const questions = open ? (JSON.parse(open.questions_json) as Array<{ question: string; options: string[]; answer: string; explanation: string }>) : [];

  return (
    <div className="space-y-3">
      {data.quizzes.map((quiz) => (
        <div key={quiz.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
          <div>
            <p className="text-sm font-medium text-slate-800">{quiz.title}</p>
            <p className="text-xs text-slate-500">
              {quiz.created_by_name} · {formatDateTime(quiz.created_at)} · {JSON.parse(quiz.questions_json).length} questions
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={quiz.status === 'approved' ? 'green' : quiz.status === 'rejected' ? 'red' : 'purple'}>{quiz.status}</Badge>
            <Button size="sm" variant="secondary" onClick={() => setOpen(quiz)}>
              Review
            </Button>
          </div>
        </div>
      ))}

      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.title ?? 'Quiz draft'} width="max-w-2xl">
        <ol className="space-y-4">
          {questions.map((question, index) => (
            <li key={index} className="rounded-lg border border-slate-200 p-3">
              <p className="text-sm font-medium text-slate-800">
                {index + 1}. {question.question}
              </p>
              <ul className="mt-2 grid gap-1 text-sm text-slate-600">
                {question.options.map((option) => (
                  <li key={option} className={option === question.answer ? 'font-medium text-emerald-700' : ''}>
                    {option === question.answer ? '✓ ' : '· '}
                    {option}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-slate-500">{question.explanation}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
          AI-generated questions can be wrong. Check correctness and curriculum fit before you approve.
        </p>
        <div className="mt-4 flex gap-2">
          <Button onClick={() => void review('approved')} loading={busy}>
            Approve for class
          </Button>
          <Button variant="secondary" onClick={() => void review('rejected')} loading={busy}>
            Reject
          </Button>
        </div>
      </Modal>
    </div>
  );
}
