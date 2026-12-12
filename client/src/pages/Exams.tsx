import { useState, type FormEvent } from 'react';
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
  Th,
  useAsync,
} from '../components/ui';
import { formatDate } from '../lib/format';

interface Exam {
  id: number;
  course_id: number;
  exam_type: string;
  exam_date: string;
  start_time: string;
  duration_minutes: number;
  room: string | null;
  code: string;
  course_title: string;
  section_name: string;
}

export default function ExamsPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<{ exams: Exam[] }>('/exams'), []);
  const [open, setOpen] = useState(false);
  const canPublish = user?.role === 'teacher' || user?.role === 'hod' || user?.role === 'admin';
  const exams = data?.exams ?? [];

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
        actions={canPublish ? <Button onClick={() => setOpen(true)}>Publish schedule</Button> : null}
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
                    <Badge tone={exam.exam_type === 'end_semester' ? 'purple' : 'blue'}>{exam.exam_type.replace('_', ' ')}</Badge>
                  </Td>
                  <Td className="text-xs">
                    {exam.start_time} · {exam.duration_minutes} min
                  </Td>
                  <Td className="text-xs">{exam.room || 'TBA'}</Td>
                  <Td className="text-xs">{exam.section_name}</Td>
                  {canPublish ? (
                    <Td>
                      <button className="text-xs text-rose-600 hover:underline" onClick={() => void remove(exam.id)}>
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

      {open ? (
        <ExamModal
          onClose={() => setOpen(false)}
          onCreated={() => {
            setOpen(false);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function ExamModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const courses = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string }> }>('/courses'), []);
  const catalog = useAsync(() => api.get<{ sections: Array<{ id: number; name: string }> }>('/catalog'), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.post('/exams', {
        course_id: Number(form.get('course_id')),
        section_id: Number(form.get('section_id')),
        exam_type: form.get('exam_type'),
        exam_date: form.get('exam_date'),
        start_time: form.get('start_time'),
        duration_minutes: Number(form.get('duration_minutes')),
        room: form.get('room'),
      });
      onCreated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Publish examination schedule">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Course">
            <Select name="course_id" required defaultValue="">
              <option value="">Select course</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Section">
            <Select name="section_id" required defaultValue="">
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
            <Select name="exam_type" defaultValue="internal">
              <option value="internal">Internal</option>
              <option value="midterm">Midterm</option>
              <option value="end_semester">End semester</option>
              <option value="practical">Practical</option>
            </Select>
          </Field>
          <Field label="Room">
            <Input name="room" placeholder="Exam Hall 1" />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Date">
            <Input name="exam_date" type="date" required />
          </Field>
          <Field label="Start time">
            <Input name="start_time" type="time" defaultValue="10:00" required />
          </Field>
          <Field label="Duration (min)">
            <Input name="duration_minutes" type="number" min={15} max={300} defaultValue={120} required />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Publish
          </Button>
        </div>
      </form>
    </Modal>
  );
}
