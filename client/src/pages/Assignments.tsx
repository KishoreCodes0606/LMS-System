import { Clock, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Meter } from '../components/charts';
import { Reveal, RevealItem } from '../components/motion';
import { useMore, useScope } from '../lib/scope';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ClassSelect, pickClass } from '../components/ClassSelect';
import { classKey, type ClassInfo } from '../lib/classes';
import {
  Alert,
  Button,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  Textarea,
  cn,
  useAsync,
} from '../components/ui';
import { localInput, relativeDue } from '../lib/format';

interface Assignment {
  id: number;
  title: string;
  description: string | null;
  due_at: string;
  max_marks: number;
  code: string;
  course_title: string;
  section_id: number;
  section_name: string;
  submission_id?: number | null;
  submission_status?: string | null;
  marks?: number | null;
  feedback?: string | null;
  submission_count?: number;
  reviewed_count?: number;
  class_size?: number;
}

const DAY = 86_400_000;

export default function AssignmentsPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<{ assignments: Assignment[] }>('/assignments'), []);
  const [createOpen, setCreateOpen] = useState(false);
  const mine = useAsync(() => (user && user.role !== 'student' ? api.get<{ classes: ClassInfo[] }>('/my-classes') : Promise.resolve({ classes: [] })), [user?.role]);
  const classes = (mine.data?.classes ?? []).filter((row) => row.can_mark && !row.correcting);
  const isTeacher = classes.length > 0;
  const scope = useScope();
  const assignments = (scope.ready ? (data?.assignments ?? []) : []).filter((row) => scope.has(row.section_id));

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Assignments</h1>
          <p className="mt-0.5 text-muted">
            {user?.role === 'student' ? 'Work moves to the right as you submit it and your teacher marks it.' : 'How far each class has got, and what is waiting for you.'}
          </p>
        </div>
        {isTeacher ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus size={18} aria-hidden />
            New assignment
          </Button>
        ) : null}
      </div>

      {scope.bar}
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {data && scope.ready && assignments.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title="No assignments yet" description={isTeacher ? 'Create one for a class you teach.' : 'Work appears here when a teacher sets it.'} />
        </div>
      ) : null}
      {data && assignments.length ? user?.role === 'student' ? <StudentBoard assignments={assignments} /> : <StaffBoard key={scope.key} assignments={assignments} /> : null}

      {createOpen ? (
        <AssignmentModal classes={classes}
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function StudentBoard({ assignments }: { assignments: Assignment[] }) {
  const byDue = [...assignments].sort((a, b) => a.due_at.localeCompare(b.due_at));
  const columns = [
    { title: 'To do', color: 'bg-orange-solid', empty: 'Nothing is waiting.', rows: byDue.filter((row) => !row.submission_status) },
    { title: 'With your teacher', color: 'bg-blue-solid', empty: 'Nothing is being marked.', rows: byDue.filter((row) => row.submission_status && row.submission_status !== 'reviewed') },
    { title: 'Marked', color: 'bg-green-solid', empty: 'No marked work yet.', rows: byDue.filter((row) => row.submission_status === 'reviewed').reverse() },
  ];
  return (
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-3">
      {columns.map((column) => (
        <section key={column.title} aria-label={column.title} className="rounded-3xl bg-ink/[0.035] p-3">
          <h2 className="flex items-center gap-2.5 px-2 pb-3 pt-1 font-semibold">
            <span className={cn('h-2 w-2 rounded-full', column.color)} aria-hidden />
            {column.title}
            <span className="ml-auto text-sm font-normal tabular-nums text-muted">{column.rows.length}</span>
          </h2>
          <Reveal className="space-y-3">
            {column.rows.length === 0 ? <p className="px-2 pb-3 text-sm text-muted">{column.empty}</p> : null}
            {column.rows.map((row) => {
              const left = Date.parse(row.due_at) - Date.now();
              return (
                <RevealItem key={row.id}>
                  <Link to={`/assignments/${row.id}`} className="sheet lift block p-4">
                    <p className="text-xs text-muted">
                      {row.code} {row.course_title}
                    </p>
                    <p className="mt-1 font-medium leading-snug">{row.title}</p>
                    {row.submission_status === 'reviewed' ? (
                      <div className="mt-4">
                        <p className="flex items-baseline justify-between text-xs text-muted">
                          <span>Your mark</span>
                          <span>
                            <span className="text-lg font-semibold tabular-nums text-ink">{row.marks}</span> / {row.max_marks}
                          </span>
                        </p>
                        <Meter percent={((row.marks ?? 0) / row.max_marks) * 100} tone="green" className="mt-1.5" />
                        {row.feedback ? <p className="mt-3 line-clamp-2 text-xs text-muted">{row.feedback}</p> : null}
                      </div>
                    ) : (
                      <p className="mt-4 flex items-center justify-between gap-3 text-xs">
                        <span className={cn('flex items-center gap-1.5', row.submission_status ? 'text-muted' : left < 0 ? 'font-medium text-danger' : left < 2 * DAY ? 'font-medium text-orange-ink' : 'text-muted')}>
                          <Clock size={14} aria-hidden />
                          {row.submission_status ? (row.submission_status === 'late' ? 'Submitted late' : 'Submitted') : relativeDue(row.due_at)}
                        </span>
                        <span className="text-muted">{row.max_marks} marks</span>
                      </p>
                    )}
                  </Link>
                </RevealItem>
              );
            })}
          </Reveal>
        </section>
      ))}
    </div>
  );
}

function StaffBoard({ assignments }: { assignments: Assignment[] }) {
  const more = useMore(assignments, 'assignments');
  return (
    <>
    <Reveal className="mt-5 grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
      {more.rows.map((row) => {
        const size = row.class_size ?? 0;
        const submitted = row.submission_count ?? 0;
        const waiting = row.reviewed_count === undefined ? null : submitted - row.reviewed_count;
        return (
          <RevealItem key={row.id}>
            <Link to={`/assignments/${row.id}`} className="sheet lift flex h-full flex-col p-5">
              <p className="flex justify-between gap-3 text-xs text-muted">
                <span>
                  {row.code}, section {row.section_name}
                </span>
                <span className={cn(Date.parse(row.due_at) < Date.now() && 'text-orange-ink')}>{relativeDue(row.due_at)}</span>
              </p>
              <h2 className="mt-1.5 text-lg font-semibold leading-snug">{row.title}</h2>
              <div className="mt-auto pt-6">
                <p className="flex items-baseline justify-between text-xs text-muted">
                  <span>
                    <span className="text-2xl font-semibold tabular-nums tracking-tight text-ink">{submitted}</span> of {size} submitted
                  </span>
                  {waiting === null ? null : <span className={cn(waiting > 0 && 'font-medium text-orange-ink')}>{waiting > 0 ? `${waiting} to mark` : submitted ? 'All marked' : ''}</span>}
                </p>
                <Meter percent={size ? (submitted / size) * 100 : 0} tone="blue" className="mt-2" />
              </div>
            </Link>
          </RevealItem>
        );
      })}
    </Reveal>
    {more.button}
    </>
  );
}

interface Editable {
  id: number;
  title: string;
  description: string | null;
  due_at: string;
  max_marks: number;
}

/** New work for a class, or changes to work that is already set. */
export function AssignmentModal({ classes = [], assignment, onClose, onSaved }: { classes?: ClassInfo[]; assignment?: Editable; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      title: form.get('title'),
      description: form.get('description'),
      due_at: new Date(String(form.get('due_at'))).toISOString(),
      max_marks: Number(form.get('max_marks')),
    };
    setBusy(true);
    setError(null);
    try {
      if (assignment) await api.put(`/assignments/${assignment.id}`, body);
      else await api.post('/assignments', { ...body, ...pickClass(form.get('class')) });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={assignment ? 'Edit assignment' : 'New assignment'}>
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        {assignment ? null : (
          <Field label="Class">
            <ClassSelect name="class" classes={classes} defaultValue={classes.length === 1 ? classKey(classes[0]) : ''} required />
          </Field>
        )}
        <Field label="Title">
          <Input name="title" required minLength={2} maxLength={200} defaultValue={assignment?.title} />
        </Field>
        <Field label="Instructions">
          <Textarea name="description" rows={4} maxLength={3000} defaultValue={assignment?.description ?? ''} placeholder="What should students hand in?" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Due">
            <Input name="due_at" type="datetime-local" required defaultValue={assignment ? localInput(assignment.due_at) : undefined} />
          </Field>
          <Field label="Maximum marks">
            <Input name="max_marks" type="number" min={1} max={100} defaultValue={assignment?.max_marks ?? 20} required />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {assignment ? 'Save changes' : 'Set assignment'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
