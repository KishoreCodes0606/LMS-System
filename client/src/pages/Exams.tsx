import { useEffect, useState, type FormEvent } from 'react';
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
import { formatDate } from '../lib/format';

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
  is_published: boolean;
  instructions: string | null;
  room: string | null;
  code: string;
  course_title: string;
  section_name: string;
}

export default function ExamsPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<{ exams: Exam[] }>('/exams'), []);
  const [open, setOpen] = useState(false);
  const [editExam, setEditExam] = useState<Exam | null>(null);
  const [marksExam, setMarksExam] = useState<Exam | null>(null);
  const canPublish = user?.role === 'teacher' || user?.role === 'hod' || user?.role === 'admin';
  const canEnterMarks = user?.role === 'teacher' || user?.role === 'admin';
  const [scope, setScope] = useState<'all' | 'upcoming' | 'past'>('all');
  const [typeFilter, setTypeFilter] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  const exams = (data?.exams ?? []).filter((exam) => {
    if (typeFilter && exam.exam_type !== typeFilter) return false;
    if (scope === 'upcoming' && exam.exam_date < today) return false;
    if (scope === 'past' && exam.exam_date >= today) return false;
    return true;
  });

  async function remove(id: number) {
    if (!window.confirm('Remove this examination schedule?')) return;
    try {
      await api.del(`/exams/${id}`);
      reload();
    } catch (err) {
      window.alert((err as Error).message);
    }
  }

  return (
    <div>
      <PageHeader
        title="Examinations"
        description="Published examination schedule for your courses and sections."
        actions={
          <>
            <Select value={scope} onChange={(event) => setScope(event.target.value as 'all' | 'upcoming' | 'past')} aria-label="Filter by date">
              <option value="all">All dates</option>
              <option value="upcoming">Upcoming</option>
              <option value="past">Past</option>
            </Select>
            <Select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Filter by type">
              <option value="">All types</option>
              <option value="internal">Internal</option>
              <option value="midterm">Midterm</option>
              <option value="end_semester">End semester</option>
              <option value="practical">Practical</option>
            </Select>
            {canPublish ? <Button onClick={() => setOpen(true)}>Publish schedule</Button> : null}
          </>
        }
      />
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      <Card>
        <CardHeader title="Schedule" subtitle={`${exams.length} examination${exams.length === 1 ? '' : 's'}`} />
        {exams.length === 0 ? (
          <EmptyState title="No examinations scheduled" description={canPublish ? 'Publish an internal, midterm or end-semester exam date.' : 'Your teachers have not published exam dates yet.'} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Course</Th>
                <Th>Type</Th>
                <Th>Time</Th>
                <Th>Room</Th>
                <Th>Section</Th>
                {canPublish ? <Th>Marks</Th> : null}
                {canPublish ? <Th /> : null}
              </tr>
            </thead>
            <tbody>
              {exams.map((exam) => (
                <tr key={exam.id}>
                  <Td className="whitespace-nowrap font-medium text-slate-800">{formatDate(exam.exam_date)}</Td>
                  <Td>
                    <p className="text-sm">{exam.code}</p>
                    <p className="text-xs text-slate-500">{exam.course_title}</p>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge tone={exam.exam_type === 'end_semester' ? 'purple' : 'blue'}>
                        {exam.exam_type.replace('_', ' ')}
                      </Badge>
                      {exam.is_published === false ? <Badge tone="amber">Draft</Badge> : null}
                    </div>
                  </Td>
                  <Td className="text-xs">
                    {exam.start_time} · {exam.duration_minutes} min
                  </Td>
                  <Td className="text-xs">{exam.room || 'TBA'}</Td>
                  <Td className="text-xs">{exam.section_name}</Td>
                  {canPublish ? (
                    <Td className="whitespace-nowrap text-xs">
                      {exam.results_published ? (
                        <Badge tone="green">Published</Badge>
                      ) : (
                        <span className="text-slate-500">Out of {exam.max_marks}</span>
                      )}
                      {canEnterMarks ? (
                        <button
                          className="ml-2 text-brand-600 hover:underline"
                          onClick={() => setMarksExam(exam)}
                        >
                          Enter marks
                        </button>
                      ) : null}
                    </Td>
                  ) : null}
                  {canPublish ? (
                    <Td className="whitespace-nowrap">
                      <button
                        className="text-xs text-brand-600 hover:underline"
                        onClick={() => setEditExam(exam)}
                      >
                        Edit
                      </button>
                      <button
                        className="ml-3 text-xs text-rose-600 hover:underline"
                        onClick={() => void remove(exam.id)}
                      >
                        Remove
                      </button>
                    </Td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {open || editExam ? (
        <ExamModal
          exam={editExam ?? undefined}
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
    <Modal open onClose={onClose} title={`Marks — ${exam.code} ${exam.exam_type.replace('_', ' ')}`} width="max-w-2xl">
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
  onClose,
  onSaved,
}: {
  exam?: Exam;
  onClose: () => void;
  onSaved: () => void;
}) {
  const courses = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string }> }>('/courses'), []);
  const catalog = useAsync(
    () => api.get<{ sections: Array<{ id: number; name: string; programme_code?: string }> }>('/catalog'),
    [],
  );
  const settings = useAsync(
    () => api.get<{ settings: { default_exam_duration: number; default_exam_max_marks: number } }>('/settings'),
    [],
  );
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
      course_id: Number(form.get('course_id')),
      section_id: Number(form.get('section_id')),
      exam_type: form.get('exam_type'),
      exam_date: form.get('exam_date'),
      start_time: form.get('start_time'),
      duration_minutes: duration,
      max_marks: maxMarks,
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
      title={exam ? 'Edit examination' : 'Publish examination schedule'}
      width="max-w-xl"
    >
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Course">
            <Select name="course_id" required defaultValue={exam ? String(exam.course_id) : ''}>
              <option value="">Select course</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Section">
            <Select name="section_id" required defaultValue={exam ? String(exam.section_id) : ''}>
              <option value="">Select section</option>
              {(catalog.data?.sections ?? []).map((section) => (
                <option key={section.id} value={section.id}>
                  {section.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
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
          A draft routine entry is hidden from students until it is published. Room and section clashes are checked on
          save.
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {exam ? 'Save changes' : 'Publish'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
