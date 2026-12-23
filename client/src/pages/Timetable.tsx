import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState, type FormEvent } from 'react';
import { confirmAction } from '../lib/confirm';
import { EASE, Segmented } from '../components/motion';
import { api } from '../lib/api';
import {
  Alert,
  Button,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  Select,
  cn,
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
    if (!(await confirmAction({ title: `Remove ${slot.code}?`, body: `${DAY_NAMES[slot.day_of_week - 1]} at ${slot.start_time} becomes free in the weekly timetable.`, action: 'Remove', danger: true }))) return;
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Timetable</h1>
          <p className="mt-0.5 text-muted">
            {user?.role === 'student' ? 'Your classes this week.' : user?.role === 'teacher' ? 'The classes you teach each week.' : 'Weekly classes across sections.'}
          </p>
        </div>
        {canManage ? (
          <Button onClick={() => setOpen(true)}>
            <Plus size={18} aria-hidden />
            Add class
          </Button>
        ) : null}
      </div>
      {problem ? <div className="mt-4"><Alert>{problem}</Alert></div> : null}
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {data && slots.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title="The timetable is empty" description={canManage ? 'Add the first class.' : 'Classes appear here once the office publishes them.'} />
        </div>
      ) : null}
      {slots.length ? <Week slots={slots} showSection={user?.role !== 'student'} onEdit={canManage ? setEditing : undefined} onRemove={canManage ? (slot) => void remove(slot) : undefined} /> : null}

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

const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};
const HOUR = 76;

interface WeekProps {
  slots: Slot[];
  showSection: boolean;
  onEdit?: (slot: Slot) => void;
  onRemove?: (slot: Slot) => void;
}

/** Classes that overlap share the width of the day, each in its own lane. */
function lanes(slots: Slot[]): Array<{ slot: Slot; lane: number; of: number }> {
  const sorted = [...slots].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const result: Array<{ slot: Slot; lane: number; of: number }> = [];
  let group: typeof result = [];
  let groupEnd = 0;
  let ends: number[] = [];
  const close = () => {
    group.forEach((row) => (row.of = ends.length));
    group = [];
    ends = [];
  };
  for (const slot of sorted) {
    const start = minutesOf(slot.start_time);
    if (start >= groupEnd) close();
    let lane = ends.findIndex((end) => end <= start);
    if (lane < 0) lane = ends.length;
    ends[lane] = minutesOf(slot.end_time);
    groupEnd = Math.max(start >= groupEnd ? 0 : groupEnd, ends[lane]);
    const row = { slot, lane, of: 1 };
    group.push(row);
    result.push(row);
  }
  close();
  return result;
}

function Week({ slots, showSection, onEdit, onRemove }: WeekProps) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const today = now.getDay();
  const [shown, setShown] = useState(String(today || 1));
  const first = Math.floor(Math.min(...slots.map((slot) => minutesOf(slot.start_time))) / 60);
  const last = Math.ceil(Math.max(...slots.map((slot) => minutesOf(slot.end_time))) / 60);
  const hours = Array.from({ length: last - first + 1 }, (_, index) => first + index);
  const top = (time: number) => ((time - first * 60) / 60) * HOUR;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const showNow = nowMinutes >= first * 60 && nowMinutes <= last * 60;
  const sections = [...new Set(slots.map((slot) => slot.section_name))].sort();

  return (
    <>
      <div className="mt-5 lg:hidden">
        <Segmented id="day-pill" label="Day" value={shown} onChange={setShown} options={DAY_NAMES.map((name, index) => ({ id: String(index + 1), label: name.slice(0, 3) }))} />
      </div>
      <div className="sheet mt-4 overflow-x-auto lg:mt-5">
        <div className="grid grid-cols-[3.75rem_1fr] lg:grid-cols-[4.25rem_repeat(6,minmax(8.5rem,1fr))]">
          <span className="border-b border-rule" />
          {DAY_NAMES.map((name, index) => (
            <div key={name} className={cn('border-b border-l border-rule px-3 py-3 text-sm', String(index + 1) !== shown && 'max-lg:hidden', index + 1 === today ? 'font-semibold text-action' : 'text-muted')}>
              {name}
              {index + 1 === today ? <span className="ml-2 text-xs font-normal">Today</span> : null}
            </div>
          ))}

          <div className="relative" style={{ height: (last - first) * HOUR + 20 }} aria-hidden>
            {hours.map((hour) => (
              <span key={hour} className="absolute right-3 text-xs tabular-nums text-muted" style={{ top: top(hour * 60) + 4 }}>
                {String(hour).padStart(2, '0')}:00
              </span>
            ))}
          </div>
          {DAY_NAMES.map((name, index) => (
            <div
              key={name}
              role="list"
              aria-label={name}
              className={cn('relative border-l border-rule', String(index + 1) !== shown && 'max-lg:hidden', index + 1 === today && 'bg-blue-soft/35')}
              style={{ backgroundImage: 'linear-gradient(var(--rule) 1px, transparent 1px)', backgroundSize: `100% ${HOUR}px`, height: (last - first) * HOUR + 20 }}
            >
              {index + 1 === today && showNow ? (
                <span className="pointer-events-none absolute inset-x-0 h-0.5 bg-danger/70" style={{ top: top(nowMinutes) }} aria-hidden>
                  <span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full bg-danger" />
                </span>
              ) : null}
              {lanes(slots.filter((slot) => slot.day_of_week === index + 1)).map(({ slot, lane, of }, order) => {
                const live = index + 1 === today && nowMinutes >= minutesOf(slot.start_time) && nowMinutes < minutesOf(slot.end_time);
                const second = showSection && sections.indexOf(slot.section_name) % 2 === 1;
                return (
                  <motion.div
                    key={slot.id}
                    role="listitem"
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: 0.05 * (index + order), duration: 0.35, ease: EASE }}
                    title={`${slot.title}, ${slot.start_time} to ${slot.end_time}, ${slot.room}, ${slot.teacher_name}, section ${slot.section_name}`}
                    className={cn(
                      'group absolute overflow-hidden rounded-xl p-2.5 text-xs transition-shadow hover:z-10 hover:shadow-float',
                      live
                        ? 'deep absolute! shadow-float'
                        : second
                          ? 'border border-violet-solid/20 bg-linear-to-b from-[#f4f0ff] to-violet-soft text-violet-ink'
                          : 'border border-blue-solid/20 bg-linear-to-b from-[#f1f5ff] to-blue-soft text-blue-ink',
                    )}
                    style={{
                      top: top(minutesOf(slot.start_time)) + 2,
                      height: top(minutesOf(slot.end_time)) - top(minutesOf(slot.start_time)) - 4,
                      left: `calc(${(lane / of) * 100}% + 3px)`,
                      width: `calc(${100 / of}% - 6px)`,
                    }}
                  >
                    <p className="truncate font-semibold leading-tight">{of > 1 ? slot.code : slot.title}</p>
                    <p className="mt-0.5 truncate tabular-nums opacity-85">{live ? 'On now' : slot.start_time}</p>
                    <p className="mt-0.5 flex items-center gap-1 truncate opacity-85">
                      <MapPin size={12} className="shrink-0" aria-hidden />
                      {slot.room}
                      {showSection ? `, ${slot.section_name}` : ''}
                    </p>
                    {onEdit && onRemove ? (
                      <span className="absolute right-1 top-1 flex rounded-lg bg-sheet opacity-0 shadow-lift transition-opacity focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                        <button type="button" aria-label={`Edit ${slot.code}`} onClick={() => onEdit(slot)} className="grid h-8 w-8 place-items-center text-action">
                          <Pencil size={14} aria-hidden />
                        </button>
                        <button type="button" aria-label={`Remove ${slot.code}`} onClick={() => onRemove(slot)} className="grid h-8 w-8 place-items-center text-danger">
                          <Trash2 size={14} aria-hidden />
                        </button>
                      </span>
                    ) : null}
                  </motion.div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {showSection && sections.length > 1 ? (
        <p className="mt-3 flex flex-wrap gap-4 text-xs text-muted">
          {sections.map((name, index) => (
            <span key={name} className="flex items-center gap-2">
              <span className={cn('h-2.5 w-2.5 rounded-sm', index % 2 ? 'bg-violet-solid' : 'bg-blue-solid')} aria-hidden />
              Section {name}
            </span>
          ))}
        </p>
      ) : null}
    </>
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
