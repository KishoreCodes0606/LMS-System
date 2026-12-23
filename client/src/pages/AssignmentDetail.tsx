import { Check, Download, Lamp, Pencil, Trash2 } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { Gauge, Meter } from '../components/charts';
import { Reveal, RevealItem } from '../components/motion';
import { BackLink, DeepPanel, DropZone, IconButton } from '../components/parts';
import { glow } from '../components/Tile';
import { Alert, Button, EmptyState, Field, Input, LoadingBlock, Modal, Textarea, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { confirmAction } from '../lib/confirm';
import { AssignmentModal } from './Assignments';
import { formatDateTime, relativeDue } from '../lib/format';

interface Assignment {
  id: number;
  title: string;
  description: string | null;
  due_at: string;
  max_marks: number;
  code: string;
  course_title: string;
  section_name: string;
  teacher_name: string;
}

interface Submission {
  id: number;
  student_id: number;
  full_name: string;
  institutional_id: string;
  file_name: string | null;
  note: string | null;
  submitted_at: string;
  status: string;
  marks: number | null;
  feedback: string | null;
}

interface DetailResponse {
  assignment: Assignment;
  submission?: Submission | null;
  submissions?: Submission[];
  can_mark?: boolean;
  can_submit?: boolean;
}

export default function AssignmentDetailPage() {
  const { id } = useParams();
  const assignmentId = Number(id);
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<DetailResponse>(`/assignments/${assignmentId}`), [assignmentId]);
  const [gradeTarget, setGradeTarget] = useState<Submission | null>(null);
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [editing, setEditing] = useState(false);
  const navigate = useNavigate();

  if (loading) return <LoadingBlock />;
  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;
  const { assignment } = data;
  const isStudent = user?.role === 'student';
  const overdue = Date.parse(assignment.due_at) < Date.now();

  async function remove() {
    if (!(await confirmAction({ title: 'Delete this assignment?', body: 'Nobody has handed anything in yet. This cannot be undone.', action: 'Delete', danger: true }))) return;
    try {
      await api.del(`/assignments/${assignmentId}`);
      navigate('/assignments');
    } catch (err) {
      setMessage({ tone: 'red', text: (err as Error).message });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setSubmitting(true);
    setMessage(null);
    try {
      const result = await api.post<{ status: string }>(`/assignments/${assignmentId}/submit`, formData);
      setMessage({ tone: 'green', text: result.status === 'late' ? 'Your work is in. It is recorded as late.' : 'Your work is in.' });
      form.reset();
      if (fileRef.current) fileRef.current.value = '';
      reload();
    } catch (err) {
      setMessage({ tone: 'red', text: `Not submitted. ${(err as Error).message}` });
    } finally {
      setSubmitting(false);
    }
  }

  const submission = data.submission;
  const reviewed = submission?.status === 'reviewed';
  const submissions = data.submissions ?? [];
  const marked = submissions.filter((row) => row.marks !== null);
  const average = marked.length ? Math.round((marked.reduce((sum, row) => sum + Number(row.marks), 0) / marked.length / assignment.max_marks) * 100) : null;

  return (
    <div>
      <BackLink to="/assignments">All assignments</BackLink>
      <DeepPanel>
        <p className="text-sm text-on-deep">
          {assignment.code} {assignment.course_title}, section {assignment.section_name}
        </p>
        <h1 className="mt-2 max-w-3xl text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{assignment.title}</h1>
        <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-4 text-sm">
          <div>
            <dt className="text-xs text-on-deep-soft">Due</dt>
            <dd className={cn('mt-0.5 font-medium', overdue && !submission && isStudent && 'text-[#ffcf5c]')}>
              {formatDateTime(assignment.due_at)} ({relativeDue(assignment.due_at).toLowerCase()})
            </dd>
          </div>
          <div>
            <dt className="text-xs text-on-deep-soft">Marks</dt>
            <dd className="mt-0.5 font-medium">{assignment.max_marks}</dd>
          </div>
          <div>
            <dt className="text-xs text-on-deep-soft">Teacher</dt>
            <dd className="mt-0.5 font-medium">{assignment.teacher_name}</dd>
          </div>
        </dl>
        {data.can_mark ? (
          <div className="mt-6 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil size={16} aria-hidden />
              Edit
            </Button>
            {submissions.length ? null : (
              <Button variant="secondary" onClick={() => void remove()}>
                <Trash2 size={16} aria-hidden />
                Delete
              </Button>
            )}
          </div>
        ) : null}
        {isStudent && !submission && data.can_submit ? (
          <Link to={`/focus?assignment=${assignment.id}`} className="btn btn-white mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold">
            <Lamp size={17} aria-hidden />
            Focus on this
          </Link>
        ) : null}
      </DeepPanel>

      {message ? <div className="mt-4"><Alert tone={message.tone}>{message.text}</Alert></div> : null}

      <div className={cn('mt-5 grid items-start gap-5', isStudent ? 'xl:grid-cols-[1.2fr_1fr]' : 'xl:grid-cols-[1fr_1.6fr]')}>
        <div className="space-y-5">
          <section className="sheet p-6">
            <h2 className="font-semibold">What to do</h2>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed text-slate-700">{assignment.description || 'Your teacher did not add instructions.'}</p>
          </section>
          {reviewed ? (
            <section className="sheet glow flex flex-wrap items-center gap-6 p-6" style={glow('green')}>
              <Gauge percent={Math.round(((submission.marks ?? 0) / assignment.max_marks) * 100)} tone="green" size={140}>
                {submission.marks} of {assignment.max_marks}
              </Gauge>
              <div className="min-w-52 flex-1">
                <h2 className="font-semibold">Feedback from your teacher</h2>
                <p className="mt-2 whitespace-pre-wrap leading-relaxed text-slate-700">{submission.feedback || 'No written feedback.'}</p>
              </div>
            </section>
          ) : null}
          {!isStudent && submissions.length ? (
            <section className="sheet grid grid-cols-2 gap-4 p-6">
              <div>
                <p className="text-3xl font-semibold tabular-nums tracking-tight">
                  {marked.length} of {submissions.length}
                </p>
                <p className="text-xs text-muted">marked</p>
              </div>
              <div>
                <p className="text-3xl font-semibold tabular-nums tracking-tight">{average === null ? '–' : `${average}%`}</p>
                <p className="text-xs text-muted">average mark</p>
              </div>
              <Meter percent={(marked.length / submissions.length) * 100} tone="blue" className="col-span-2" />
            </section>
          ) : null}
        </div>

        {isStudent ? (
          <div className="space-y-5">
            {submission ? (
              <section className="sheet p-6" aria-label="Your submission">
                <p className="flex items-center gap-3 font-semibold">
                  <span className={cn('grid h-9 w-9 place-items-center rounded-full text-white', submission.status === 'late' ? 'bg-orange-solid' : 'bg-green-solid')}>
                    <Check size={18} strokeWidth={2.5} aria-hidden />
                  </span>
                  {submission.status === 'late' ? 'Submitted late' : 'Submitted'}
                </p>
                <p className="mt-3 text-sm text-muted">
                  Received {formatDateTime(submission.submitted_at)}. Receipt number {submission.id}.
                </p>
                {submission.note ? <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm">{submission.note}</p> : null}
                {submission.file_name ? (
                  <Button size="sm" variant="secondary" className="mt-3 max-w-full" onClick={() => void api.download(`/assignments/submissions/${submission.id}/file`, submission.file_name ?? 'submission')}>
                    <Download size={16} aria-hidden />
                    <span className="truncate">{submission.file_name}</span>
                  </Button>
                ) : null}
              </section>
            ) : null}
            {!data.can_submit && !reviewed ? (
              <p className="px-2 text-sm text-muted">This semester is finished, so work can no longer be handed in.</p>
            ) : reviewed ? (
              <p className="px-2 text-sm text-muted">Marked work cannot be changed. Speak to your teacher about a correction.</p>
            ) : (
              <form onSubmit={submit} className="sheet space-y-4 p-6">
                <h2 className="font-semibold">{submission ? 'Replace your submission' : 'Hand in your work'}</h2>
                {/* A new key clears the chosen file name after a submission. */}
                <DropZone key={submission?.submitted_at ?? 'new'} name="file" accept=".pdf,.txt,.md,.csv" hint="PDF, TXT, MD or CSV, up to 10 MB" inputRef={fileRef} />
                <Field label="Note to your teacher (optional with a file)">
                  <Textarea name="note" />
                </Field>
                {overdue ? <p className="text-sm font-medium text-orange-ink">The deadline has passed, so this will be marked late.</p> : null}
                <Button type="submit" loading={submitting} className="w-full">
                  {submission ? 'Replace submission' : 'Submit'}
                </Button>
              </form>
            )}
          </div>
        ) : submissions.length === 0 ? (
          <div className="sheet">
            <EmptyState title="No submissions yet" description="Work appears here as students hand it in." />
          </div>
        ) : (
          <Reveal className="space-y-3">
            {[...submissions]
              .sort((a, b) => Number(a.marks !== null) - Number(b.marks !== null))
              .map((row) => (
                <RevealItem key={row.id} className="sheet flex flex-wrap items-center gap-4 p-4">
                  <Avatar name={row.full_name} className="h-11 w-11" />
                  <div className="min-w-40 flex-1">
                    <p className="font-medium leading-tight">{row.full_name}</p>
                    <p className={cn('text-xs', row.status === 'late' ? 'text-orange-ink' : 'text-muted')}>
                      {formatDateTime(row.submitted_at)}
                      {row.status === 'late' ? ', late' : ''}
                    </p>
                  </div>
                  {row.marks === null ? null : (
                    <p className="text-lg font-semibold tabular-nums">
                      {row.marks}
                      <span className="text-sm font-normal text-muted"> / {assignment.max_marks}</span>
                    </p>
                  )}
                  <div className="flex items-center gap-1">
                    {row.file_name ? <IconButton label={`Download ${row.file_name}`} icon={Download} onClick={() => void api.download(`/assignments/submissions/${row.id}/file`, row.file_name ?? 'submission')} /> : null}
                    {data.can_mark ? (
                      <Button size="sm" variant={row.marks === null ? 'primary' : 'secondary'} onClick={() => setGradeTarget(row)}>
                        {row.marks === null ? 'Mark' : 'Change mark'}
                      </Button>
                    ) : null}
                  </div>
                </RevealItem>
              ))}
          </Reveal>
        )}
      </div>

      {editing ? (
        <AssignmentModal
          assignment={assignment}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setMessage({ tone: 'green', text: 'Saved. Students are told when the deadline moves.' });
            reload();
          }}
        />
      ) : null}
      {gradeTarget ? (
        <GradeModal
          submission={gradeTarget}
          maxMarks={assignment.max_marks}
          onClose={() => setGradeTarget(null)}
          onSaved={() => {
            setGradeTarget(null);
            setMessage({ tone: 'green', text: 'Mark and feedback saved. The student has been notified.' });
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function GradeModal({
  submission,
  maxMarks,
  onClose,
  onSaved,
}: {
  submission: Submission;
  maxMarks: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.post(`/assignments/submissions/${submission.id}/grade`, {
        marks: Number(form.get('marks')),
        feedback: form.get('feedback'),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Mark ${submission.full_name}`}>
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        {submission.note ? (
          <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            <p className="text-xs text-slate-500">Student note</p>
            <p className="mt-1 whitespace-pre-wrap">{submission.note}</p>
          </div>
        ) : null}
        <Field label={`Marks (out of ${maxMarks})`}>
          <Input name="marks" type="number" min={0} max={maxMarks} step="0.5" defaultValue={submission.marks ?? ''} required />
        </Field>
        <Field label="Feedback">
          <Textarea name="feedback" defaultValue={submission.feedback ?? ''} placeholder="What was strong, what to improve" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save mark
          </Button>
        </div>
      </form>
    </Modal>
  );
}
