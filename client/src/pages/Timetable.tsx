import { MapPin, Pencil, Trash2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
import { dateThisWeek } from '../lib/classes';

export interface Slot {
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
  section_label?: string;
  /** Dates on which this weekly class does not take place. */
  cancelled?: Array<{ date: string; reason: string | null }>;
}

export default function TimetablePage() {
  const { user } = useAuth();
  const staff = user?.role !== 'student';
  const { data, loading, error, reload } = useAsync(() => api.get<{ timetable: Slot[] }>('/timetable'), []);
  const [chosen, setChosen] = useState<Slot | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [section, setSection] = useState('');
  const [mine, setMine] = useState(user?.role === 'teacher');
  const all = data?.timetable ?? [];
  const teaches = all.some((slot) => slot.teacher_id === user?.id);
  const sections = [...new Map(all.map((slot) => [slot.section_id, slot.section_label ?? slot.section_name])).entries()];
  const slots = all.filter((slot) => (mine ? slot.teacher_id === user?.id : !section || slot.section_id === Number(section)));
  const canSetUp = user?.role === 'admin' || user?.role === 'hod';

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Timetable</h1>
          <p className="mt-0.5 text-muted">{!staff ? 'Your classes this week.' : teaches ? 'Choose one of your classes to start or cancel it.' : 'Weekly classes of the running sections.'}</p>
        </div>
        {staff ? (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {teaches && user?.role !== 'teacher' ? (
              <Segmented id="whose-week" label="Whose week" value={mine ? 'mine' : 'all'} onChange={(value) => setMine(value === 'mine')} options={[{ id: 'mine', label: 'My classes' }, { id: 'all', label: 'All sections' }]} />
            ) : null}
            {!mine && sections.length > 1 ? (
              <Select aria-label="Section" value={section} onChange={(event) => setSection(event.target.value)} className="w-full sm:w-80">
                <option value="">Every section</option>
                {sections.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </Select>
            ) : null}
            {canSetUp ? (
              <Link to={section ? `/setup/sections/${section}?view=timetable` : '/setup'} className="btn btn-plain inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-medium">
                <Pencil size={16} aria-hidden />
                Change the timetable
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
      {message ? <div className="mt-4"><Alert tone="green">{message}</Alert></div> : null}
      {loading && !data ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {data && slots.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title="The timetable is empty" description={canSetUp ? 'Weekly classes are added for each section under class setup.' : 'Classes appear here once your department publishes them.'} />
        </div>
      ) : null}
      {slots.length ? <Week slots={slots} showSection={staff} onOpen={(slot) => (user?.role === 'admin' || slot.teacher_id === user?.id ? () => setChosen(slot) : undefined)} /> : null}
      {chosen ? (
        <ClassModal
          slot={chosen}
          onClose={() => setChosen(null)}
          onSaved={(text) => {
            setChosen(null);
            setMessage(text);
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
  /** What a click on the class does, if anything. */
  onOpen?: (slot: Slot) => (() => void) | undefined;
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

export function Week({ slots, showSection, onEdit, onRemove, onOpen }: WeekProps) {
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
  const sectionName = (slot: Slot) => slot.section_label ?? slot.section_name;
  const sections = [...new Set(slots.map(sectionName))].sort();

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
                <span className="pointer-events-none absolute inset-x-0 h-0.5 bg-danger-fill/70" style={{ top: top(nowMinutes) }} aria-hidden>
                  <span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full bg-danger-fill" />
                </span>
              ) : null}
              {lanes(slots.filter((slot) => slot.day_of_week === index + 1)).map(({ slot, lane, of }, order) => {
                const live = index + 1 === today && nowMinutes >= minutesOf(slot.start_time) && nowMinutes < minutesOf(slot.end_time);
                const second = showSection && sections.indexOf(sectionName(slot)) % 2 === 1;
                const off = slot.cancelled?.some((row) => row.date === dateThisWeek(slot.day_of_week)) ?? false;
                const open = onOpen?.(slot);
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
                      off
                        ? 'border border-dashed border-edge/70 bg-sheet text-muted'
                        : live
                        ? 'deep absolute! shadow-float'
                        : second
                          ? 'border border-violet-mark/25 bg-violet-soft shadow-lift text-violet-ink'
                          : 'border border-blue-mark/25 bg-blue-soft shadow-lift text-blue-ink',
                    )}
                    style={{
                      top: top(minutesOf(slot.start_time)) + 2,
                      height: top(minutesOf(slot.end_time)) - top(minutesOf(slot.start_time)) - 4,
                      left: `calc(${(lane / of) * 100}% + 3px)`,
                      width: `calc(${100 / of}% - 6px)`,
                    }}
                  >
                    {open ? <button type="button" onClick={open} aria-label={`Open ${slot.code}, ${name} ${slot.start_time}`} className="absolute inset-0 z-[1] rounded-xl" /> : null}
                    <p className={cn('truncate font-semibold leading-tight', off && 'line-through')}>{of > 1 ? slot.code : slot.title}</p>
                    <p className="mt-0.5 truncate tabular-nums opacity-85">{off ? 'Cancelled this week' : live ? 'On now' : slot.start_time}</p>
                    <p className="mt-0.5 flex items-center gap-1 truncate opacity-85">
                      <MapPin size={12} className="shrink-0" aria-hidden />
                      {slot.room}
                      {showSection ? `, ${slot.section_name}` : ''}
                    </p>
                    {onEdit && onRemove ? (
                      <span className="absolute right-1 top-1 z-[2] flex rounded-lg bg-sheet opacity-0 shadow-lift transition-opacity focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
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
              {slots[0].section_label ? name : `Section ${name}`}
            </span>
          ))}
        </p>
      ) : null}
    </>
  );
}

/** Start this week's class of a slot, or call it off. */
function ClassModal({ slot, onClose, onSaved }: { slot: Slot; onClose: () => void; onSaved: (text: string) => void }) {
  const navigate = useNavigate();
  const dates = [-1, 0, 1, 2].map((weeks) => dateThisWeek(slot.day_of_week, weeks));
  const today = new Date().toLocaleDateString('en-CA');
  const [date, setDate] = useState(dates.find((value) => value >= today) ?? dates[1]);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const off = slot.cancelled?.find((row) => row.date === date);
  const spoken = new Date(`${date}T00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  async function act(action: 'start' | 'cancel' | 'restore') {
    setBusy(true);
    setError(null);
    try {
      const { id } = await api.post<{ id: number }>(`/timetable/${slot.id}/class`, { date, action, reason });
      if (action === 'start') navigate(`/attendance?course=${slot.course_id}&section=${slot.section_id}&session=${id}`);
      else onSaved(action === 'cancel' ? `${slot.code} on ${spoken} is cancelled. The students were told.` : `${slot.code} on ${spoken} takes place. The students were told.`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={slot.title}>
      <div className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        <p className="text-sm text-muted">
          {slot.section_label}. {slot.start_time} to {slot.end_time}, {slot.room}
        </p>
        <Field label="Date">
          <Select value={date} onChange={(event) => setDate(event.target.value)}>
            {dates.map((value) => (
              <option key={value} value={value}>
                {new Date(`${value}T00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
                {value === today ? ' (today)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        {off ? (
          <Alert tone="amber">This class is cancelled.{off.reason ? ` ${off.reason}` : ''}</Alert>
        ) : (
          <Field label="Reason, if you cancel (optional)">
            <Input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} />
          </Field>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {off ? (
            <Button variant="secondary" loading={busy} onClick={() => void act('restore')}>
              It takes place after all
            </Button>
          ) : (
            <Button variant="secondary" loading={busy} onClick={() => void act('cancel')} disabled={date < today}>
              Cancel this class
            </Button>
          )}
          <Button loading={busy} onClick={() => void act('start')} disabled={date > today || Boolean(off)}>
            {date === today ? 'Start class' : 'Open the register'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
