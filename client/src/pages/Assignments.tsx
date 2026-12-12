import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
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
  Table,
  Td,
  Textarea,
  Th,
  useAsync,
} from '../components/ui';
import { formatDate, relativeDue } from '../lib/format';

interface Assignment {
  id: number;
  title: string;
  description: string | null;
  due_at: string;
  max_marks: number;
  code: string;
  course_title: string;
  section_name: string;
  submission_id?: number | null;
  submission_status?: string | null;
  marks?: number | null;
  feedback?: string | null;
  submission_count?: number;
  reviewed_count?: number;
  class_size?: number;
}

interface Course {
  id: number;
  code: string;
  title: string;
}

export default function AssignmentsPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<{ assignments: Assignment[] }>('/assignments'), []);
  const [createOpen, setCreateOpen] = useState(false);
  const isTeacher = user?.role === 'teacher';
  const assignments = data?.assignments ?? [];

  return (
    <div>
      <PageHeader
        title="Assignments"
        description={
          user?.role === 'student'
            ? 'Submit work and read your teacher’s feedback.'
            : user?.role === 'teacher'
              ? 'Create tasks and review student submissions.'
              : 'Assignments across your scope of access.'
        }
        actions={isTeacher ? <Button onClick={() => setCreateOpen(true)}>New assignment</Button> : null}
      />

      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}

      <Card>
        <CardHeader title={`${assignments.length} assignment${assignments.length === 1 ? '' : 's'}`} />
        {assignments.length === 0 && !loading ? (
          <EmptyState
            title="No assignments"
            description={isTeacher ? 'Create a task for one of your assigned classes.' : 'Nothing has been published for your courses yet.'}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Title</Th>
                <Th>Course</Th>
                <Th>Due</Th>
                {user?.role === 'student' ? <Th>Status</Th> : <Th>Submissions</Th>}
                <Th />
              </tr>
            </thead>
            <tbody>
              {assignments.map((item) => (
                <tr key={item.id}>
                  <Td>
                    <Link to={`/assignments/${item.id}`} className="font-medium text-slate-800 hover:text-brand-700">
                      {item.title}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {item.code} · Section {item.section_name} · {item.max_marks} marks
                    </p>
                  </Td>
                  <Td className="text-xs">{item.course_title}</Td>
                  <Td className="whitespace-nowrap">
                    <p className="text-sm">{formatDate(item.due_at)}</p>
                    <p className={`text-xs ${Date.parse(item.due_at) < Date.now() ? 'text-rose-500' : 'text-slate-500'}`}>
                      {relativeDue(item.due_at)}
                    </p>
                  </Td>
                  {user?.role === 'student' ? (
                    <Td>
                      {item.submission_status === 'reviewed' ? (
                        <Badge tone="green">
                          Reviewed · {item.marks}/{item.max_marks}
                        </Badge>
                      ) : item.submission_status ? (
                        <Badge tone="blue">{item.submission_status === 'late' ? 'Submitted late' : 'Submitted'}</Badge>
                      ) : (
                        <Badge tone="amber">Pending</Badge>
                      )}
                    </Td>
                  ) : (
                    <Td className="text-xs">
                      {item.submission_count ?? 0} / {item.class_size ?? 0}
                      {typeof item.reviewed_count === 'number' ? ` · ${item.reviewed_count} reviewed` : ''}
                    </Td>
                  )}
                  <Td>
                    <Link
                      to={`/assignments/${item.id}`}
                      className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Open
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {createOpen ? (
        <CreateAssignmentModal
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function CreateAssignmentModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const [courseId, setCourseId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const dueLocal = String(form.get('due_at'));
    try {
      await api.post('/assignments', {
        course_id: Number(courseId),
        section_id: Number(form.get('section_id')),
        title: form.get('title'),
        description: form.get('description'),
        due_at: new Date(dueLocal).toISOString(),
        max_marks: Number(form.get('max_marks')),
      });
      onCreated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="New assignment">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Course">
          <Select value={courseId} onChange={(e) => setCourseId(e.target.value)} required>
            <option value="">Select course</option>
            {(courses.data?.courses ?? []).map((course) => (
              <option key={course.id} value={course.id}>
                {course.code} — {course.title}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Section">
            <Input name="section_id" type="number" min={1} required placeholder="Section id" />
          </Field>
          <Field label="Maximum marks">
            <Input name="max_marks" type="number" min={1} max={100} defaultValue={20} required />
          </Field>
        </div>
        <Field label="Title">
          <Input name="title" required minLength={2} placeholder="Unit 4 worksheet" />
        </Field>
        <Field label="Instructions">
          <Textarea name="description" placeholder="What should students submit?" />
        </Field>
        <Field label="Due date and time">
          <Input name="due_at" type="datetime-local" required />
        </Field>
        <p className="text-xs text-slate-500">
          The section list is small in the prototype. Use the roster tab of the course to check section ids.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Publish assignment
          </Button>
        </div>
      </form>
    </Modal>
  );
}
