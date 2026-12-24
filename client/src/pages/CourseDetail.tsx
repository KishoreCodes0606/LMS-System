import { BookOpenText, Download, Eye, FileText, Lamp, Pencil, PencilRuler, RefreshCw, Repeat2, ScrollText, Sparkles, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { AreaTrend, Gauge, Meter } from '../components/charts';
import { ClassHistory } from '../components/ClassHistory';
import { CourseMap } from './CourseMap';
import { confirmAction } from '../lib/confirm';
import { Reveal, RevealItem, Segmented } from '../components/motion';
import { DraftReview, draftSummary, type QuestionDraft } from '../components/DraftReview';
import { BackLink, DropZone, IconButton, SearchField } from '../components/parts';
import { RegisterStrip } from '../components/RegisterStrip';
import { IconChip } from '../components/Tile';
import { Alert, Badge, Button, EmptyState, Field, Input, LoadingBlock, Modal, Select, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { attendancePlan, attendanceTrend, attended } from '../lib/attendance';
import { useAuth } from '../lib/auth';
import { formatDate, formatDateTime } from '../lib/format';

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
  kind: 'notes' | 'past_paper';
  exam_year: number | null;
  exam_type: string | null;
}

interface Summary {
  points: Array<{ heading: string | null; text: string; quote: string; own_words: boolean }>;
  provider: string;
  sections: number;
  read: number;
}

const EXAM_TYPES: Record<string, string> = { internal: 'Internal', midterm: 'Midterm', end_semester: 'End semester', practical: 'Practical' };

/** The note, with the searched words marked and the first one in view. */
function NoteText({ text, find }: { text: string; find: string }) {
  const first = useRef<HTMLElement>(null);
  useEffect(() => {
    // The braces matter: newer browsers return a promise here, and an effect may not return one.
    first.current?.scrollIntoView({ block: 'center' });
  }, []);
  const words = find.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  // "graphs" also marks "graph": the search itself finds other forms of a word.
  const stems = words.map((word) => word.replace(/(ies|es|s|ing|ed)$/, '')).filter((word) => word.length > 2);
  if (!stems.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${stems.join('|')})`, 'giu'));
  return (
    <>
      {parts.map((part, at) =>
        at % 2 ? (
          <mark key={at} ref={at === 1 ? first : undefined} className="rounded-sm bg-amber-soft text-inherit">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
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

type Tab = 'materials' | 'map' | 'attendance' | 'students' | 'drafts';
const TABS: Tab[] = ['materials', 'map', 'attendance', 'students', 'drafts'];

export default function CourseDetailPage() {
  const { id } = useParams();
  const courseId = Number(id);
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((value) => value === params.get('tab')) ?? 'materials';
  const setTab = (next: Tab) => setParams(next === 'materials' ? {} : { tab: next }, { replace: true });
  const detail = useAsync(() => api.get<CourseDetail>(`/courses/${courseId}`), [courseId]);
  const isStaff = user?.role !== 'student';

  if (detail.loading) return <LoadingBlock label="Opening the subject" />;
  if (detail.error) return <Alert>{detail.error}</Alert>;
  if (!detail.data) return null;
  const { course, teachers, canManage } = detail.data;
  // One person may teach several sections.
  const team = [...new Map(teachers.map((row) => [row.id, { ...row, sections: teachers.filter((t) => t.id === row.id).map((t) => t.section_name) }])).values()];

  return (
    <div>
      <BackLink to="/subjects">All subjects</BackLink>
      <div className="deep aurora rounded-3xl p-6 shadow-float sm:p-8">
        <span aria-hidden className="absolute -bottom-12 right-2 -z-1 select-none text-[13rem] font-bold leading-none tracking-tighter text-white/7">
          {course.code.replace(/\D/g, '')}
        </span>
        <p className="text-sm text-on-deep">
          {course.code}, semester {course.semester_number}, {course.credits} credits
        </p>
        <h1 className="mt-2 max-w-3xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">{course.title}</h1>
        {course.description ? <p className="mt-3 max-w-2xl text-on-deep">{course.description}</p> : null}
        <ul className="mt-7 flex flex-wrap gap-3">
          {team.map((teacher) => (
            <li key={teacher.id} className="glass flex items-center gap-3 py-2 pl-2 pr-4">
              <Avatar name={teacher.full_name} className="h-9 w-9" />
              <span className="text-sm leading-tight">
                <span className="block font-medium">{teacher.full_name}</span>
                <a href={`mailto:${teacher.email}`} className="text-xs text-on-deep-soft underline-offset-2 hover:text-white hover:underline">
                  {isStaff ? `Section ${teacher.sections.join(' and ')}` : teacher.email}
                </a>
              </span>
            </li>
          ))}
          {team.length === 0 ? <li className="text-sm text-on-deep">No teacher is assigned yet.</li> : null}
        </ul>
      </div>

      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented<Tab>
          id="course-tab"
          label="Subject sections"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'materials', label: 'Materials' },
            { id: 'map', label: 'Subject map' },
            { id: 'attendance', label: 'Attendance' },
            ...(isStaff ? ([{ id: 'students', label: 'Students' }, { id: 'drafts', label: 'Question drafts' }] as Array<{ id: Tab; label: string }>) : []),
          ]}
        />
        <span className="flex flex-wrap gap-1">
          {isStaff ? null : (
            <>
              <Link to={`/practice?course=${courseId}`} className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-violet-ink transition hover:bg-violet-soft">
                <Repeat2 size={16} aria-hidden />
                Practise
              </Link>
              <Link to={`/focus?course=${courseId}`} className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-amber-ink transition hover:bg-amber-soft">
                <Lamp size={16} aria-hidden />
                Focus
              </Link>
            </>
          )}
          <Link to="/tutor" className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-violet-ink transition hover:bg-violet-soft">
            <Sparkles size={16} aria-hidden />
            Ask the tutor
          </Link>
        </span>
      </div>

      {tab === 'materials' ? <MaterialsTab courseId={courseId} canManage={canManage} /> : null}
      {tab === 'map' ? <CourseMap courseId={courseId} /> : null}
      {tab === 'attendance' ? isStaff ? <ClassHistory courseId={courseId} /> : <MyAttendance courseId={courseId} /> : null}
      {tab === 'students' ? <StudentsTab courseId={courseId} /> : null}
      {tab === 'drafts' ? <DraftsTab courseId={courseId} /> : null}
    </div>
  );
}

function MaterialsTab({ courseId, canManage }: { courseId: number; canManage: boolean }) {
  const { data, loading, error, reload } = useAsync(() => api.get<{ resources: Resource[] }>(`/resources?course_id=${courseId}`), [courseId]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Resource | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; text: string; find: string } | null>(null);
  const [kind, setKind] = useState<Resource['kind']>('notes');
  const [aiOutput, setAiOutput] = useState<(Summary & { title: string }) | null>(null);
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
      setAdding(false);
      setMessage(kind === 'notes' ? 'Material added. It is being prepared for the tutor.' : 'Past paper added.');
      reload();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  // A concept of the course map opens its note directly.
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get('note')) || null;
  const find = params.get('find') ?? '';
  useEffect(() => {
    const note = data?.resources.find((row) => row.id === asked);
    if (note) {
      setKind(note.kind);
      void openText(note.id, note.title, find);
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, asked]);

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setUploading(true);
    setFormError(null);
    try {
      await api.patch(`/resources/${editing!.id}`, { title: form.get('title'), description: form.get('description'), audience: form.get('audience') });
      setEditing(null);
      setMessage('Material saved.');
      reload();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function openText(resourceId: number, title: string, words = '') {
    try {
      const data = await api.get<{ resource: { text_content: string } }>(`/resources/${resourceId}`);
      setPreview({ title, text: data.resource.text_content ?? '', find: words });
    } catch (err) {
      setFormError((err as Error).message);
    }
  }

  async function summarize(resourceId: number, title: string) {
    setAiBusy(resourceId);
    setFormError(null);
    try {
      const data = await api.post<Summary>('/ai/summarize', { resource_id: resourceId });
      setAiOutput({ title: `Summary of ${title}`, ...data });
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
      await api.post('/ai/quiz', { resource_id: resourceId, count: 5, title });
      setMessage('Questions drafted. Decide about each one under Question drafts.');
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
    if (!(await confirmAction({ title: 'Delete this material?', body: 'Students lose access and the tutor stops using it. This cannot be undone.', action: 'Delete', danger: true }))) return;
    try {
      await api.del(`/resources/${resourceId}`);
      reload();
    } catch (err) {
      setFormError((err as Error).message);
    }
  }

  const all = data?.resources ?? [];
  const papers = all.filter((row) => row.kind === 'past_paper');
  const shown = kind === 'notes' ? all.filter((row) => row.kind === 'notes') : [...papers].sort((a, b) => Number(b.exam_year) - Number(a.exam_year));

  return (
    <div className="space-y-4">
      {formError && !adding && !editing ? <Alert>{formError}</Alert> : null}
      {message ? <Alert tone="green">{message}</Alert> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          id="material-kind"
          label="Kind of material"
          value={kind}
          onChange={setKind}
          options={[
            { id: 'notes', label: 'Notes', count: all.length - papers.length },
            { id: 'past_paper', label: 'Past papers', count: papers.length },
          ]}
        />
        {canManage ? (
          <Button onClick={() => setAdding(true)}>
            <Upload size={17} aria-hidden />
            {kind === 'notes' ? 'Add material' : 'Add past paper'}
          </Button>
        ) : null}
      </div>
      {loading && !data ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {data && !shown.length ? (
        <div className="sheet">
          {kind === 'notes' ? (
            <EmptyState title="No study material yet" description={canManage ? 'Add your unit notes. The tutor can then answer from them.' : 'Your teacher has not added notes for this subject yet.'} />
          ) : (
            <EmptyState title="No past papers yet" description={canManage ? 'Add papers of earlier years, so students see how questions are asked. The tutor does not read them.' : 'Your teacher has not added papers of earlier years yet.'} />
          )}
        </div>
      ) : null}

      <Reveal className="grid gap-4 lg:grid-cols-2">
        {shown.map((resource) => (
          <RevealItem key={resource.id} className="sheet flex flex-col p-5">
            <div className="flex items-start gap-4">
              <IconChip icon={kind === 'notes' ? FileText : ScrollText} tone={kind === 'past_paper' ? 'amber' : resource.status === 'failed' ? 'orange' : 'blue'} className="h-12 w-12" />
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold leading-snug">{resource.title}</h2>
                <p className="mt-0.5 truncate text-xs text-muted">
                  {resource.file_name}, {Math.max(1, Math.round(resource.size_bytes / 1024))} KB, {formatDate(resource.created_at)}
                </p>
                <p className="mt-2 flex flex-wrap gap-1.5">
                  {resource.kind === 'past_paper' ? (
                    <Badge tone="amber">
                      {resource.exam_type ? `${EXAM_TYPES[resource.exam_type]}, ` : ''}
                      {resource.exam_year}
                    </Badge>
                  ) : null}
                  {resource.status === 'indexed' ? <Badge tone="purple">Tutor can read it</Badge> : null}
                  {resource.status === 'pending' && resource.kind === 'notes' ? <Badge tone="amber">Preparing for the tutor</Badge> : null}
                  {resource.status === 'failed' ? <Badge tone="red">Tutor cannot read it</Badge> : null}
                  {canManage && resource.audience !== 'students' ? <Badge>{resource.audience === 'faculty' ? 'Faculty only' : 'Everyone'}</Badge> : null}
                </p>
                {resource.status === 'failed' && resource.index_message ? <p className="mt-2 text-xs text-danger">{resource.index_message}</p> : null}
              </div>
            </div>
            <div className="mt-auto flex flex-wrap items-center gap-1 pt-5">
              <Button size="sm" variant="secondary" onClick={() => void openText(resource.id, resource.title)}>
                <Eye size={16} aria-hidden />
                Read
              </Button>
              {resource.kind === 'notes' ? (
                <Button size="sm" variant="secondary" loading={aiBusy === resource.id} onClick={() => void summarize(resource.id, resource.title)}>
                  <Sparkles size={16} className="text-violet-mark" aria-hidden />
                  Summary
                </Button>
              ) : null}
              <span className="ml-auto flex">
                <IconButton label={`Download ${resource.title}`} icon={Download} onClick={() => void api.download(`/resources/${resource.id}/download`, resource.file_name)} />
                {canManage ? (
                  <>
                    <IconButton label={`Edit ${resource.title}`} icon={Pencil} onClick={() => setEditing(resource)} />
                    {resource.kind === 'notes' ? (
                      <>
                        <IconButton label="Draft questions from this" icon={PencilRuler} disabled={aiBusy === resource.id} onClick={() => void draftQuiz(resource.id, resource.title)} />
                        <IconButton label="Prepare for the tutor again" icon={RefreshCw} disabled={aiBusy === resource.id} onClick={() => void reindex(resource.id)} />
                      </>
                    ) : null}
                    <IconButton label={`Delete ${resource.title}`} icon={Trash2} danger onClick={() => void remove(resource.id)} />
                  </>
                ) : null}
              </span>
            </div>
          </RevealItem>
        ))}
      </Reveal>

      {adding ? (
        <Modal open onClose={() => setAdding(false)} title={kind === 'notes' ? 'Add study material' : 'Add a past paper'}>
          <form onSubmit={upload} className="space-y-4">
            {formError ? <Alert>{formError}</Alert> : null}
            <DropZone name="file" accept=".pdf,.txt,.md,.csv" hint="PDF, TXT, MD or CSV, up to 10 MB" inputRef={fileRef} />
            <Field label="Title">
              <Input name="title" required minLength={2} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Who can see it">
                <Select name="audience" defaultValue="students">
                  <option value="students">Students</option>
                  <option value="faculty">Faculty only</option>
                  <option value="all">Everyone</option>
                </Select>
              </Field>
              <Field label="Description (optional)">
                <Input name="description" />
              </Field>
            </div>
            {kind === 'past_paper' ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Year">
                  <Input name="exam_year" type="number" required min={1950} max={new Date().getFullYear() + 1} defaultValue={new Date().getFullYear() - 1} />
                </Field>
                <Field label="Examination">
                  <Select name="exam_type" defaultValue="end_semester">
                    {Object.entries(EXAM_TYPES).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            ) : null}
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="course_id" value={courseId} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={uploading}>
                {kind === 'notes' ? 'Add material' : 'Add past paper'}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
      {editing ? (
        <Modal open onClose={() => setEditing(null)} title="Edit study material">
          <form onSubmit={saveDetails} className="space-y-4">
            {formError ? <Alert>{formError}</Alert> : null}
            <Field label="Title">
              <Input name="title" required minLength={2} defaultValue={editing.title} />
            </Field>
            <Field label="Description (optional)">
              <Input name="description" defaultValue={editing.description ?? ''} />
            </Field>
            <Field label="Who can see it" hint="Changing this takes effect at once, also for the tutor.">
              <Select name="audience" defaultValue={editing.audience}>
                <option value="students">Students</option>
                <option value="faculty">Faculty only</option>
                <option value="all">Everyone</option>
              </Select>
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={uploading}>
                Save changes
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.title ?? ''} width="max-w-3xl">
        <p className="whitespace-pre-wrap font-serif leading-[1.75]">{preview ? <NoteText key={preview.title} text={preview.text} find={preview.find} /> : null}</p>
      </Modal>
      <Modal open={Boolean(aiOutput)} onClose={() => setAiOutput(null)} title={aiOutput?.title ?? ''} width="max-w-2xl">
        {aiOutput ? (
          <div className="ai-draft p-5">
            <p className="mb-4 text-xs font-medium text-violet-ink">
              {aiOutput.provider === 'quotes'
                ? 'The AI model is not running now. These are leading sentences of each section, word for word.'
                : 'Written by AI, one part for each section, and compared with the note. Open a part to see its source.'}
              {aiOutput.sections > aiOutput.read ? ` It covers the first ${aiOutput.read} of ${aiOutput.sections} sections.` : ''}
            </p>
            <ol className="space-y-4">
              {aiOutput.points.map((point, at) => (
                <li key={at}>
                  {point.heading ? <h3 className="text-sm font-semibold">{point.heading}</h3> : null}
                  <p className="leading-relaxed">{point.text}</p>
                  {point.own_words ? (
                    <details className="mt-1 text-sm text-muted">
                      <summary className="inline-flex min-h-8 cursor-pointer items-center text-xs font-medium">In the note</summary>
                      <p className="border-l-2 border-violet-mark/50 pl-3 font-serif">{point.quote}</p>
                    </details>
                  ) : aiOutput.provider === 'quotes' ? null : (
                    <p className="mt-0.5 text-xs text-muted">In the words of the note</p>
                  )}
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function StudentsTab({ courseId }: { courseId: number }) {
  const { data, loading, error } = useAsync(() => api.get<{ students: RosterStudent[] }>(`/courses/${courseId}/roster`), [courseId]);
  const [query, setQuery] = useState('');
  if (loading) return <LoadingBlock />;
  if (error) return <Alert>{error}</Alert>;
  const students = [...(data?.students ?? [])]
    .filter((row) => `${row.full_name} ${row.institutional_id}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101));
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SearchField aria-label="Search students" placeholder="Name or roll number" value={query} onChange={(event) => setQuery(event.target.value)} className="w-full sm:w-72" />
        <p className="text-sm text-muted">Lowest attendance first</p>
      </div>
      {students.length === 0 ? <div className="sheet"><EmptyState title={query ? 'No student matches' : 'No students are enrolled'} /></div> : null}
      <Reveal className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {students.map((student) => {
          const low = student.percent !== null && student.percent < 75;
          return (
            <RevealItem key={`${student.id}-${student.section_name}`} className="sheet flex items-center gap-4 p-4">
              <Avatar name={student.full_name} className="h-11 w-11" />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">{student.full_name}</span>
                  <span className={cn('font-semibold tabular-nums', low && 'text-danger')}>{student.percent === null ? 'New' : `${Math.round(student.percent)}%`}</span>
                </p>
                <Meter percent={student.percent ?? 0} target={75} tone={low ? 'orange' : 'green'} className="my-1.5 h-1.5" />
                <p className="text-xs text-muted">
                  Roll {student.institutional_id.slice(-3)}, section {student.section_name}, {student.attended} of {student.marked}
                </p>
              </div>
            </RevealItem>
          );
        })}
      </Reveal>
    </div>
  );
}

function MyAttendance({ courseId }: { courseId: number }) {
  const { data, loading, error } = useAsync(
    () => api.get<{ attendance: Array<{ course_id: number; marks: Array<{ date: string; status: string }> }>; attendance_required: number }>('/dashboard'),
    [],
  );
  if (loading) return <LoadingBlock />;
  if (error || !data) return <Alert>{error}</Alert>;
  const marks = data.attendance.find((row) => row.course_id === courseId)?.marks ?? [];
  if (!marks.length) return <div className="sheet"><EmptyState title="No classes marked yet" description="Your attendance appears here after the first class is marked." /></div>;
  const present = attended(marks);
  const required = data.attendance_required;
  return (
    <div className="sheet grid items-center gap-8 p-6 md:grid-cols-[auto_1fr]">
      <Gauge percent={Math.round((present / marks.length) * 100)} target={required} size={180}>
        {present} of {marks.length}
      </Gauge>
      <div className="min-w-0 space-y-5">
        <p className="text-2xl font-semibold leading-tight tracking-tight">{attendancePlan(present, marks.length, required)}</p>
        <RegisterStrip marks={marks} />
        {marks.length > 1 ? <AreaTrend name="Running attendance" points={attendanceTrend(marks)} target={required} tone="green" height={110} /> : null}
      </div>
    </div>
  );
}

function DraftsTab({ courseId }: { courseId: number }) {
  const { data, loading, error, reload } = useAsync(() => api.get<{ quizzes: QuestionDraft[] }>(`/ai/quizzes?course_id=${courseId}`), [courseId]);
  const [open, setOpen] = useState<QuestionDraft | null>(null);

  if (loading) return <LoadingBlock />;
  if (error) return <Alert>{error}</Alert>;
  if (!data?.quizzes.length) {
    return (
      <div className="sheet">
        <EmptyState title="No question drafts" description="Open Materials and choose “Draft questions from this” on any note." />
      </div>
    );
  }
  return (
    <>
      <Reveal className="grid gap-4 md:grid-cols-2">
        {data.quizzes.map((quiz) => (
          <RevealItem key={quiz.id}>
            <button type="button" onClick={() => setOpen(quiz)} className="ai-draft lift flex w-full items-center gap-4 p-5 text-left">
              <BookOpenText size={20} strokeWidth={1.75} className="shrink-0 text-violet-mark" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block font-medium leading-snug">{quiz.concept_name ?? quiz.title}</span>
                <span className="text-xs text-muted">
                  {draftSummary(quiz)}, {formatDateTime(quiz.created_at)}
                </span>
              </span>
              <DraftStatus status={quiz.status} />
            </button>
          </RevealItem>
        ))}
      </Reveal>
      {open ? (
        <DraftReview
          key={open.id}
          draft={open}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

function DraftStatus({ status }: { status: QuestionDraft['status'] }) {
  return <Badge tone={status === 'approved' ? 'green' : status === 'rejected' ? 'red' : 'purple'}>{{ approved: 'Approved', rejected: 'Rejected', draft: 'To check' }[status]}</Badge>;
}
