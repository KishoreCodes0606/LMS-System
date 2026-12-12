import { useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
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
  Table,
  Td,
  Textarea,
  Th,
  useAsync,
} from '../components/ui';
import { formatDateTime } from '../lib/format';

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
}

export default function AssignmentDetailPage() {
  const { id } = useParams();
  const assignmentId = Number(id);
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<DetailResponse>(`/assignments/${assignmentId}`), [assignmentId]);
  const [gradeTarget, setGradeTarget] = useState<Submission | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);

  if (loading) return <LoadingBlock />;
  if (error) return <Card className="p-5 text-sm text-rose-600">{error}</Card>;
  if (!data) return null;
  const { assignment } = data;
  const isStudent = user?.role === 'student';
  const overdue = Date.parse(assignment.due_at) < Date.now();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setSubmitting(true);
    setMessage(null);
    try {
      const result = await api.post<{ status: string }>(`/assignments/${assignmentId}/submit`, formData);
      setMessage(result.status === 'late' ? 'Submitted after the deadline and marked late.' : 'Submission saved.');
      form.reset();
      if (fileRef.current) fileRef.current.value = '';
      reload();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <PageHeader
        back={
          <Link to="/assignments" className="mb-3 inline-block text-xs font-medium text-brand-600 hover:underline">
            ← All assignments
          </Link>
        }
        title={assignment.title}
        description={`${assignment.code} · ${assignment.course_title} · Section ${assignment.section_name}`}
        actions={
          <Badge tone={overdue ? 'amber' : 'blue'}>
            Due {formatDateTime(assignment.due_at)}
          </Badge>
        }
      />

      {message ? <Alert tone={message.includes('late') || message.includes('saved') ? 'green' : 'red'}>{message}</Alert> : null}

      <div className="mt-4 grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-800">Instructions</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">
            {assignment.description || 'No extra instructions were added.'}
          </p>
          <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-500">Maximum marks</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{assignment.max_marks}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-500">Teacher</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{assignment.teacher_name}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-500">Deadline</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{formatDateTime(assignment.due_at)}</dd>
            </div>
          </dl>
        </Card>

        {isStudent ? (
          <div className="space-y-4">
            {data.submission ? (
              <Card className="p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-800">Your submission</h2>
                  <Badge tone={data.submission.status === 'reviewed' ? 'green' : data.submission.status === 'late' ? 'amber' : 'blue'}>
                    {data.submission.status}
                  </Badge>
                </div>
                <p className="mt-2 text-xs text-slate-500">Submitted {formatDateTime(data.submission.submitted_at)}</p>
                {data.submission.note ? (
                  <p className="mt-2 rounded-md bg-slate-50 p-2 text-sm text-slate-600">{data.submission.note}</p>
                ) : null}
                {data.submission.file_name ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-2"
                    onClick={() => void api.download(`/assignments/submissions/${data.submission!.id}/file`, data.submission!.file_name ?? 'submission')}
                  >
                    Download {data.submission.file_name}
                  </Button>
                ) : null}
                {data.submission.status === 'reviewed' ? (
                  <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                    <p className="text-sm font-semibold text-emerald-800">
                      Marks: {data.submission.marks} / {assignment.max_marks}
                    </p>
                    <p className="mt-1 text-sm text-emerald-900">{data.submission.feedback || 'No written feedback.'}</p>
                  </div>
                ) : null}
              </Card>
            ) : null}

            <Card>
              <CardHeader title={data.submission ? 'Resubmit work' : 'Submit your work'} subtitle="Attach a file or write a note." />
              <form onSubmit={submit} className="space-y-3 p-5">
                <Field label="Note">
                  <Textarea name="note" placeholder="Short answer or comment" />
                </Field>
                <Field label="File (optional, max 10 MB)">
                  <input ref={fileRef} type="file" name="file" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                </Field>
                <Button type="submit" loading={submitting} disabled={data.submission?.status === 'reviewed'}>
                  {data.submission ? 'Update submission' : 'Submit assignment'}
                </Button>
                {overdue ? <p className="text-xs text-amber-700">The deadline has passed. Your submission will be marked late.</p> : null}
                {data.submission?.status === 'reviewed' ? (
                  <p className="text-xs text-slate-500">Reviewed submissions cannot be changed. Contact your teacher for a correction.</p>
                ) : null}
              </form>
            </Card>
          </div>
        ) : (
          <Card>
            <CardHeader title="Submissions" subtitle={`${data.submissions?.length ?? 0} received`} />
            {(data.submissions ?? []).length === 0 ? (
              <EmptyState title="No submissions yet" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Student</Th>
                    <Th>Submitted</Th>
                    <Th>Status</Th>
                    <Th>Marks</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {(data.submissions ?? []).map((submission) => (
                    <tr key={submission.id}>
                      <Td>
                        <p className="font-medium text-slate-800">{submission.full_name}</p>
                        <p className="text-xs text-slate-500">{submission.institutional_id}</p>
                      </Td>
                      <Td className="text-xs">{formatDateTime(submission.submitted_at)}</Td>
                      <Td>
                        <Badge tone={submission.status === 'reviewed' ? 'green' : submission.status === 'late' ? 'amber' : 'blue'}>
                          {submission.status}
                        </Badge>
                      </Td>
                      <Td className="text-xs">
                        {submission.marks === null ? '—' : `${submission.marks}/${assignment.max_marks}`}
                      </Td>
                      <Td>
                        <div className="flex gap-1">
                          {submission.file_name ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                void api.download(`/assignments/submissions/${submission.id}/file`, submission.file_name ?? 'submission')
                              }
                            >
                              File
                            </Button>
                          ) : null}
                          <Button size="sm" variant="secondary" onClick={() => setGradeTarget(submission)}>
                            Review
                          </Button>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        )}
      </div>

      {gradeTarget ? (
        <GradeModal
          submission={gradeTarget}
          maxMarks={assignment.max_marks}
          onClose={() => setGradeTarget(null)}
          onSaved={() => {
            setGradeTarget(null);
            setMessage('Grade and feedback saved.');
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
    <Modal open onClose={onClose} title={`Review — ${submission.full_name}`}>
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        {submission.note ? (
          <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            <p className="text-xs uppercase tracking-wide text-slate-500">Student note</p>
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
            Save review
          </Button>
        </div>
      </form>
    </Modal>
  );
}
