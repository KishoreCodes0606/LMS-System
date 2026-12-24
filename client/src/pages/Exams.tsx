import { Clock, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { confirmAction } from '../lib/confirm';
import { Reveal, RevealItem, Segmented } from '../components/motion';
import { DateChip, glow } from '../components/Tile';
import { useMore, useScope } from '../lib/scope';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ClassSelect, pickClass } from '../components/ClassSelect';
import { classKey, type ClassInfo } from '../lib/classes';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  Select,
  Textarea,
  cn,
  useAsync,
} from '../components/ui';

interface Exam {
  id: number;
  course_id: number;
  section_id: number;
  exam_type: string;
  exam_date: string;
  start_time: string;
  duration_minutes: number;
  max_marks: number;
  results_published: boolean;
  marks_entered?: number;
  is_published: boolean;
  instructions: string | null;
  room: string | null;
  code: string;
  course_title: string;
  section_name: string;
}

function daysUntil(date: string): string {
  const now = new Date();
  const days = Math.round((new Date(`${date}T00:00`).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
}

export default function ExamsPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<{ exams: Exam[] }>('/exams'), []);
  const [open, setOpen] = useState(false);
  const [editExam, setEditExam] = useState<Exam | null>(null);
  const [marksExam, setMarksExam] = useState<Exam | null>(null);
  const mine = useAsync(() => (user && user.role !== 'student' ? api.get<{ classes: ClassInfo[] }>('/my-classes') : Promise.resolve({ classes: [] })), [user?.role]);
  const classes = mine.data?.classes ?? [];
  const own = (exam: Exam) => classes.find((row) => row.course_id === exam.course_id && row.section_id === exam.section_id);
  const plannable = classes.filter((row) => (row.can_mark || row.can_set_up) && !row.correcting);
  const canPublish = plannable.length > 0;
  const [scope, setScope] = useState<'all' | 'upcoming' | 'past'>('upcoming');
  const [typeFilter, setTypeFilter] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  const college = useScope();
  const matching = (college.ready ? (data?.exams ?? []) : []).filter((exam) => {
    if (!college.has(exam.section_id)) return false;
    if (typeFilter && exam.exam_type !== typeFilter) return false;
    if (scope === 'upcoming' && exam.exam_date < today) return false;
    if (scope === 'past' && exam.exam_date >= today) return false;
    return true;
  });
  const more = useMore(matching, `${college.key}-${scope}-${typeFilter}`, 40);
  const exams = more.rows;

  const [problem, setProblem] = useState<string | null>(null);

  async function remove(id: number) {
    setProblem(null);
    if (!(await confirmAction({ title: 'Remove this exam?', body: 'It disappears from every student calendar.', action: 'Remove', danger: true }))) return;
    try {
      await api.del(`/exams/${id}`);
      reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  const next = exams.find((exam) => exam.exam_date >= today);
  const months = [...new Set(exams.map((exam) => exam.exam_date.slice(0, 7)))];

  return (
    <div>
      {problem ? <Alert>{problem}</Alert> : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Examinations</h1>
          <p className="mt-0.5 text-muted">{next ? `Next is ${next.course_title}, ${daysUntil(next.exam_date)}.` : 'Nothing is coming up.'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            id="exam-pill"
            label="Dates"
            value={scope}
            onChange={setScope}
            options={[
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'past', label: 'Past' },
              { id: 'all', label: 'All' },
            ]}
          />
          <Select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Type" className="w-auto!">
            <option value="">All types</option>
            <option value="internal">Internal</option>
            <option value="midterm">Midterm</option>
            <option value="end_semester">End semester</option>
            <option value="practical">Practical</option>
          </Select>
          {canPublish ? (
            <Button onClick={() => setOpen(true)}>
              <Plus size={18} aria-hidden />
              Add exam
            </Button>
          ) : null}
        </div>
      </div>
      {college.bar}
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {data && college.ready && exams.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title="No examinations here" description={scope === 'all' ? 'Dates appear once they are published.' : 'Try another date range or type.'} />
        </div>
      ) : null}

      {months.map((month) => (
        <section key={`${scope}-${typeFilter}-${month}`} className="mt-7">
          <h2 className="mb-3 text-sm font-medium text-muted">{new Date(`${month}-01T00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2>
          <Reveal className="relative space-y-3 before:absolute before:bottom-8 before:left-[1.45rem] before:top-8 before:w-px before:bg-ink/12">
            {exams
              .filter((exam) => exam.exam_date.startsWith(month))
              .map((exam) => {
                const done = exam.exam_date < today;
                return (
                  <RevealItem key={exam.id} className="relative flex items-center gap-4">
                    <span className={cn('z-1 rounded-xl bg-desk', done && 'opacity-70')}>
                      <DateChip date={`${exam.exam_date}T00:00`} tone={exam === next ? 'pink' : 'sky'} />
                    </span>
                    <div className={cn('sheet flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-3 p-4 sm:px-5', exam === next && 'glow')} style={exam === next ? glow('pink') : undefined}>
                      <div className="min-w-48 flex-1">
                        <p className="font-medium leading-snug">{exam.course_title}</p>
                        <p className="text-xs text-muted">
                          {exam.code}, {exam.exam_type.replace('_', ' ')}
                          {user?.role !== 'student' ? `, section ${exam.section_name}` : ''}
                        </p>
                      </div>
                      <p className="flex items-center gap-1.5 text-sm tabular-nums">
                        <Clock size={15} className="text-muted" aria-hidden />
                        {exam.start_time}, {exam.duration_minutes} min
                      </p>
                      <p className="flex items-center gap-1.5 text-sm">
                        <MapPin size={15} className="text-muted" aria-hidden />
                        {exam.room || 'Room to follow'}
                      </p>
                      {exam === next ? <span className="text-sm font-semibold text-pink-ink">{daysUntil(exam.exam_date)}</span> : null}
                      {own(exam)?.can_mark || own(exam)?.can_set_up ? (
                        <div className="flex items-center gap-1">
                          {exam.is_published === false ? <Badge tone="amber">Draft</Badge> : null}
                          {exam.results_published ? <Badge tone="green">Results out</Badge> : null}
                          {own(exam)?.can_mark ? (
                            <Button size="sm" variant="secondary" onClick={() => setMarksExam(exam)}>
                              Marks
                            </Button>
                          ) : null}
                          <button type="button" aria-label={`Edit ${exam.code} exam`} onClick={() => setEditExam(exam)} className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-slate-100 hover:text-ink">
                            <Pencil size={16} aria-hidden />
                          </button>
                          <button type="button" aria-label={`Remove ${exam.code} exam`} onClick={() => void remove(exam.id)} className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-slate-100 hover:text-danger">
                            <Trash2 size={16} aria-hidden />
                          </button>
                        </div>
                      ) : null}
                      {exam.instructions ? <p className="w-full text-xs text-muted">{exam.instructions}</p> : null}
                    </div>
                  </RevealItem>
                );
              })}
          </Reveal>
        </section>
      ))}

      {more.button}

      {open || editExam ? (
        <ExamModal
          exam={editExam ?? undefined}
          classes={editExam ? classes : plannable}
          onClose={() => {
            setOpen(false);
            setEditExam(null);
          }}
          onSaved={() => {
            setOpen(false);
            setEditExam(null);
            reload();
          }}
        />
      ) : null}

      {marksExam ? (
        <MarksModal
          exam={marksExam}
          onClose={() => setMarksExam(null)}
          onSaved={() => {
            setMarksExam(null);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

interface RosterRow {
  student_id: number;
  full_name: string;
  institutional_id: string;
  marks: number | null;
}

function MarksModal({
  exam,
  onClose,
  onSaved,
}: {
  exam: Exam;
  onClose: () => void;
  onSaved: () => void;
}) {
  const roster = useAsync(() => api.get<{ exam: Exam; roster: RosterRow[] }>(`/exams/${exam.id}/results`), [exam.id]);
  const [marks, setMarks] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!roster.data) return;
    const next: Record<number, string> = {};
    roster.data.roster.forEach((row) => {
      next[row.student_id] = row.marks === null ? '' : String(row.marks);
    });
    setMarks(next);
  }, [roster.data]);

  async function save(publish?: boolean) {
    setBusy(true);
    setError(null);
    try {
      const records = Object.entries(marks).map(([studentId, value]) => ({
        student_id: Number(studentId),
        marks: value.trim() === '' ? null : Number(value),
      }));
      await api.put(`/exams/${exam.id}/results`, { records, publish });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Marks for ${exam.code} ${exam.exam_type.replace('_', ' ')}`} width="max-w-2xl">
      <p className="mb-3 text-xs text-slate-500">
        Maximum marks: {exam.max_marks}. Only enrolled students are listed. Published marks become visible on the student
        result sheet.
      </p>
      {error ? <Alert>{error}</Alert> : null}
      {roster.loading ? <LoadingBlock /> : null}
      {roster.error ? <Alert>{roster.error}</Alert> : null}
      {roster.data ? (
        <>
          <div className="space-y-2">
            {roster.data.roster.map((row) => (
              <div
                key={row.student_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2"
              >
                <div>
                  <p className="text-sm font-medium text-slate-800">{row.full_name}</p>
                  <p className="text-xs text-slate-500">{row.institutional_id}</p>
                </div>
                <Input
                  type="number"
                  min={0}
                  max={exam.max_marks}
                  step="0.5"
                  value={marks[row.student_id] ?? ''}
                  onChange={(event) =>
                    setMarks((prev) => ({ ...prev, [row.student_id]: event.target.value }))
                  }
                  className="w-28"
                  aria-label={`Marks for ${row.full_name}`}
                />
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="secondary" onClick={() => void save()} loading={busy}>
              Save marks
            </Button>
            <Button onClick={() => void save(true)} loading={busy}>
              Save and publish
            </Button>
          </div>
        </>
      ) : null}
    </Modal>
  );
}

function ExamModal({
  exam,
  classes,
  onClose,
  onSaved,
}: {
  exam?: Exam;
  classes: ClassInfo[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const settings = useAsync(
    () => api.get<{ settings: { default_exam_duration: number; default_exam_max_marks: number } }>('/settings'),
    [],
  );
  const marked = Boolean(exam && Number(exam.marks_entered));
  const [duration, setDuration] = useState(exam?.duration_minutes ?? 120);
  const [maxMarks, setMaxMarks] = useState(exam?.max_marks ?? 100);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Institution defaults apply only to a new examination.
    if (exam || !settings.data) return;
    setDuration(settings.data.settings.default_exam_duration);
    setMaxMarks(settings.data.settings.default_exam_max_marks);
  }, [settings.data, exam]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      // A locked field is left out, and the server keeps what is there.
      ...(marked ? {} : { ...pickClass(form.get('class')), max_marks: maxMarks }),
      exam_type: form.get('exam_type'),
      exam_date: form.get('exam_date'),
      start_time: form.get('start_time'),
      duration_minutes: duration,
      room: form.get('room'),
      instructions: form.get('instructions'),
      is_published: form.get('is_published') === 'on',
    };
    setBusy(true);
    setError(null);
    try {
      if (exam) await api.put(`/exams/${exam.id}`, payload);
      else await api.post('/exams', payload);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={exam ? 'Edit examination' : 'Add an examination'}
      width="max-w-xl"
    >
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Class" hint={marked ? 'Marks are entered, so the class and the maximum marks stay as they are.' : undefined}>
          <ClassSelect name="class" classes={classes} defaultValue={exam ? classKey(exam) : classes.length === 1 ? classKey(classes[0]) : ''} required disabled={marked} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type">
            <Select name="exam_type" defaultValue={exam?.exam_type ?? 'internal'}>
              <option value="internal">Internal</option>
              <option value="midterm">Midterm</option>
              <option value="end_semester">End semester</option>
              <option value="practical">Practical</option>
            </Select>
          </Field>
          <Field label="Room">
            <Input name="room" placeholder="Exam Hall 1" defaultValue={exam?.room ?? ''} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Date">
            <Input name="exam_date" type="date" required defaultValue={exam?.exam_date ?? ''} />
          </Field>
          <Field label="Start time">
            <Input name="start_time" type="time" defaultValue={exam?.start_time ?? '10:00'} required />
          </Field>
          <Field label="Duration (min)">
            <Input
              type="number"
              min={15}
              max={300}
              value={duration}
              onChange={(event) => setDuration(Number(event.target.value))}
              required
            />
          </Field>
        </div>
        <Field label="Maximum marks">
          <Input
            type="number"
            min={1}
            max={500}
            value={maxMarks}
            disabled={marked}
            onChange={(event) => setMaxMarks(Number(event.target.value))}
            required
          />
        </Field>
        <Field label="Instructions (optional)" hint="Shown with the routine entry, for example seating or allowed items.">
          <Textarea name="instructions" rows={3} defaultValue={exam?.instructions ?? ''} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            name="is_published"
            className="h-4 w-4"
            defaultChecked={exam ? exam.is_published !== false : true}
          />
          Visible to students
        </label>
        <p className="text-xs text-slate-500">
          Students are told when you publish, and when the date, time or room changes. Clashes of rooms and sections are refused.
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {exam ? 'Save changes' : 'Save'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
