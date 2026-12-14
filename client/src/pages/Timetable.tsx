import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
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
  useAsync,
} from '../components/ui';
import { DAY_NAMES } from '../lib/format';
import { useAuth } from '../lib/auth';

interface Slot {
  id: number;
  section_id: number;
  course_id: number;
  teacher_id: number;
  semester_id: number;
  day_of_week: number;
  start_time: string;
  end_time: string;
  room: string;
  code: string;
  title: string;
  teacher_name: string;
  section_name: string;
}

export default function TimetablePage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<{ timetable: Slot[] }>('/timetable'), []);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Slot | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const slots = data?.timetable ?? [];
  const canManage = user?.role === 'admin';

  async function remove(slot: Slot) {
    if (!window.confirm(`Remove ${slot.code} on ${DAY_NAMES[slot.day_of_week - 1]} at ${slot.start_time}?`)) return;
    try {
      await api.del(`/timetable/${slot.id}`);
      setProblem(null);
      reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  return (
    <div>
      <PageHeader
        title="Weekly timetable"
        description={
          user?.role === 'student'
            ? 'Class slots for the courses you are enrolled in.'
            : user?.role === 'teacher'
              ? 'Your assigned teaching slots.'
              : 'Class schedule across the configured sections.'
        }
        actions={canManage ? <Button onClick={() => setOpen(true)}>Add class</Button> : null}
      />
      {problem ? <Alert>{problem}</Alert> : null}
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {!loading && !error && slots.length === 0 ? (
        <Card>
          <EmptyState
            title="No timetable entries"
            description={canManage ? 'Add the first class slot.' : 'An administrator or HOD adds class slots for each section.'}
          />
        </Card>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {DAY_NAMES.map((day, index) => {
          const daySlots = slots
            .filter((slot) => slot.day_of_week === index + 1)
            .sort((a, b) => a.start_time.localeCompare(b.start_time));
          return (
            <Card key={day} className="flex flex-col">
              <CardHeader title={day} subtitle={`${daySlots.length} class${daySlots.length === 1 ? '' : 'es'}`} />
              <div className="flex-1 space-y-2 p-4">
                {daySlots.length === 0 ? <p className="text-sm text-slate-400">No classes</p> : null}
                {daySlots.map((slot) => (
                  <div key={slot.id} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-brand-700">
                        {slot.start_time}–{slot.end_time}
                      </p>
                      <Badge tone="blue">Sec {slot.section_name}</Badge>
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-800">
                      {slot.code} · {slot.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {slot.teacher_name} · {slot.room}
                    </p>
                    {canManage ? (
                      <div className="mt-2 flex gap-3 text-xs">
                        <button className="text-brand-600 hover:underline" onClick={() => setEditing(slot)}>
                          Edit
                        </button>
                        <button className="text-rose-600 hover:underline" onClick={() => void remove(slot)}>
                          Remove
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </Card>
          );
        })}
      </div>

      {open || editing ? (
        <SlotModal
          slot={editing ?? undefined}
          onClose={() => {
            setOpen(false);
            setEditing(null);
          }}
          onSaved={() => {
            setOpen(false);
            setEditing(null);
            setProblem(null);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function SlotModal({ slot, onClose, onSaved }: { slot?: Slot; onClose: () => void; onSaved: () => void }) {
  const catalog = useAsync(
    () =>
      api.get<{
        courses: Array<{ id: number; code: string }>;
        sections: Array<{ id: number; name: string; semester_id: number }>;
        semesters: Array<{ id: number; number: number; academic_year: string }>;
      }>('/catalog'),
    [],
  );
  const teachers = useAsync(
    () => api.get<{ users: Array<{ id: number; full_name: string; department_name: string | null }> }>('/users?role=teacher'),
    [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const sectionId = Number(form.get('section_id'));
    const section = (catalog.data?.sections ?? []).find((row) => row.id === sectionId);
    const payload = {
      section_id: sectionId,
      course_id: Number(form.get('course_id')),
      teacher_id: Number(form.get('teacher_id')),
      semester_id: section?.semester_id ?? Number(form.get('semester_id')),
      day_of_week: Number(form.get('day_of_week')),
      start_time: form.get('start_time'),
      end_time: form.get('end_time'),
      room: form.get('room'),
    };
    setBusy(true);
    setError(null);
    try {
      if (slot) await api.put(`/timetable/${slot.id}`, payload);
      else await api.post('/timetable', payload);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={slot ? 'Edit class slot' : 'Add class slot'} width="max-w-xl">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Course">
            <Select name="course_id" required defaultValue={slot ? String(slot.course_id) : ''}>
              <option value="">Select course</option>
              {(catalog.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Section">
            <Select name="section_id" required defaultValue={slot ? String(slot.section_id) : ''}>
              <option value="">Select section</option>
              {(catalog.data?.sections ?? []).map((section) => (
                <option key={section.id} value={section.id}>
                  {section.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Teacher">
          <Select name="teacher_id" required defaultValue={slot ? String(slot.teacher_id) : ''}>
            <option value="">Select teacher</option>
            {(teachers.data?.users ?? []).map((teacher) => (
              <option key={teacher.id} value={teacher.id}>
                {teacher.full_name}
                {teacher.department_name ? ` · ${teacher.department_name}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Day">
            <Select name="day_of_week" defaultValue={String(slot?.day_of_week ?? 1)} required>
              {DAY_NAMES.map((day, index) => (
                <option key={day} value={index + 1}>
                  {day}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Start time">
            <Input name="start_time" type="time" defaultValue={slot?.start_time ?? '09:00'} required />
          </Field>
          <Field label="End time">
            <Input name="end_time" type="time" defaultValue={slot?.end_time ?? '10:00'} required />
          </Field>
        </div>
        <Field label="Room" hint="Rooms cannot double-book, and neither can a teacher or a section.">
          <Input name="room" required defaultValue={slot?.room ?? ''} placeholder="Room 204" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {slot ? 'Save changes' : 'Add slot'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
