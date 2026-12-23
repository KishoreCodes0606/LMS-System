import { ChevronLeft, ChevronRight } from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { SPRING, Segmented } from '../components/motion';
import { IconButton } from '../components/parts';
import { Alert, Button, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { SOFT, TONE_HEX, type Tone } from '../lib/tones';

interface Event {
  id: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  type: 'class' | 'exam' | 'quiz' | 'assignment' | 'announcement';
  title: string;
  subtitle: string;
  link: string;
}

const TYPE_LABEL: Record<Event['type'], string> = {
  class: 'Class',
  exam: 'Examination',
  quiz: 'Quiz',
  assignment: 'Assignment',
  announcement: 'Notice',
};

const TYPE_TONE: Record<Event['type'], Tone> = {
  class: 'blue',
  exam: 'pink',
  quiz: 'violet',
  assignment: 'orange',
  announcement: 'sky',
};

const shortDay = (date: Date) => date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function iso(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function monthStart(cursor: Date): Date {
  return new Date(cursor.getFullYear(), cursor.getMonth(), 1);
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export default function CalendarPage() {
  const [cursor, setCursor] = useState(() => monthStart(new Date()));
  const [type, setType] = useState<Event['type'] | ''>('');
  const [view, setView] = useState<'month' | 'week'>('month');
  const [selected, setSelected] = useState<string | null>(iso(new Date()));

  const rangeStart = view === 'month' ? monthStart(cursor) : addDays(cursor, -((cursor.getDay() + 6) % 7));
  const rangeEnd = view === 'month' ? addDays(monthStart(cursor), 41) : addDays(rangeStart, 6);

  const { data, loading, error } = useAsync(
    () => api.get<{ events: Event[] }>(`/student/calendar?from=${iso(rangeStart)}&to=${iso(rangeEnd)}`),
    [iso(rangeStart), iso(rangeEnd)],
  );

  const events = useMemo(
    () => (data?.events ?? []).filter((event) => !type || event.type === type),
    [data, type],
  );

  const gridStart = view === 'month' ? addDays(monthStart(cursor), -((monthStart(cursor).getDay() + 6) % 7)) : rangeStart;
  const days = Array.from({ length: view === 'month' ? 42 : 7 }, (_, index) => addDays(gridStart, index));
  const forDay = (date: string) => events.filter((event) => event.date === date);

  const todayKey = iso(new Date());
  const picked = selected ? forDay(selected) : [];
  const step = (direction: 1 | -1) =>
    setCursor(view === 'month' ? new Date(cursor.getFullYear(), cursor.getMonth() + direction, 1) : addDays(cursor, 7 * direction));

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1">
          <h1 className="mr-2 w-full text-3xl font-semibold sm:w-auto sm:min-w-64">
            {view === 'month' ? cursor.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : `${shortDay(rangeStart)} to ${shortDay(rangeEnd)}`}
          </h1>
          <IconButton label="Earlier" icon={ChevronLeft} onClick={() => step(-1)} />
          <IconButton label="Later" icon={ChevronRight} onClick={() => step(1)} />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setCursor(view === 'month' ? monthStart(new Date()) : new Date());
              setSelected(todayKey);
            }}
          >
            Today
          </Button>
        </div>
        <Segmented
          id="calendar-view"
          label="View"
          value={view}
          onChange={(next) => {
            // Keep the picked day in sight when the view changes.
            const day = selected ? new Date(`${selected}T00:00`) : new Date();
            setCursor(next === 'month' ? monthStart(day) : day);
            setView(next);
          }}
          options={[
            { id: 'month', label: 'Month' },
            { id: 'week', label: 'Week' },
          ]}
        />
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Show">
        {(['', ...Object.keys(TYPE_LABEL)] as Array<Event['type'] | ''>).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={type === value}
            onClick={() => setType(value)}
            className={cn('flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-sm transition', type === value ? 'border-ink bg-ink text-white' : 'border-ink/10 bg-sheet text-muted hover:border-edge hover:text-ink')}
          >
            {value ? <span className="h-2 w-2 rounded-full" style={{ background: TONE_HEX[TYPE_TONE[value]] }} aria-hidden /> : null}
            {value ? TYPE_LABEL[value] : 'Everything'}
          </button>
        ))}
      </div>
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}

      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[1fr_21rem]">
        <motion.div key={iso(rangeStart) + view} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }} className={cn('sheet transition-opacity', loading && 'opacity-60')}>
          <div className="grid grid-cols-7 border-b border-rule text-center text-xs text-muted">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
              <div key={day} className="py-2.5">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day, index) => {
              const key = iso(day);
              const dayEvents = forDay(key);
              const inRange = view === 'week' || day.getMonth() === cursor.getMonth();
              const room = view === 'week' ? 6 : 3;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected === key}
                  aria-label={`${day.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}, ${dayEvents.length} ${dayEvents.length === 1 ? 'event' : 'events'}`}
                  onClick={() => setSelected(key)}
                  className={cn(
                    'relative flex min-h-16 flex-col gap-1 border-rule/70 p-1.5 text-left transition-colors hover:bg-slate-50 sm:p-2',
                    view === 'week' ? 'md:min-h-72' : 'md:min-h-28',
                    index % 7 !== 6 && 'border-r',
                    index < days.length - 7 && 'border-b',
                    !inRange && 'bg-slate-50/70 text-muted',
                  )}
                >
                  {selected === key ? <motion.span layoutId="picked-day" transition={SPRING} className="pointer-events-none absolute inset-0.5 rounded-xl ring-2 ring-action" /> : null}
                  <span className={cn('grid h-7 w-7 place-items-center rounded-full text-sm tabular-nums', key === todayKey && 'bg-action font-semibold text-white')}>{day.getDate()}</span>
                  <span className="flex flex-wrap gap-1 md:hidden" aria-hidden>
                    {dayEvents.slice(0, 4).map((event) => (
                      <span key={event.id} className="h-1.5 w-1.5 rounded-full" style={{ background: TONE_HEX[TYPE_TONE[event.type]] }} />
                    ))}
                  </span>
                  <span className="hidden min-w-0 space-y-1 md:block" aria-hidden>
                    {dayEvents.slice(0, room).map((event) => (
                      <span key={event.id} className={cn('block truncate rounded-md px-1.5 py-0.5 text-xs', SOFT[TYPE_TONE[event.type]])}>
                        {event.title.replace(' · ', ' ')}
                      </span>
                    ))}
                    {dayEvents.length > room ? <span className="block px-1.5 text-xs text-muted">{dayEvents.length - room} more</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </motion.div>

        <section className="sheet p-5 xl:sticky xl:top-20" aria-live="polite">
          <h2 className="text-lg font-semibold">{selected ? new Date(`${selected}T00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Pick a day'}</h2>
          {picked.length === 0 ? <p className="mt-2 text-sm text-muted">Nothing on this day.</p> : null}
          <ol className="mt-3 space-y-2">
            {picked.map((event) => (
              <li key={event.id}>
                <Link to={event.link} className="flex gap-3 rounded-xl p-2 transition hover:bg-slate-50">
                  <span className="w-1 shrink-0 rounded-full" style={{ background: TONE_HEX[TYPE_TONE[event.type]] }} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-xs text-muted">
                      {TYPE_LABEL[event.type]}
                      {event.start_time ? `, ${event.start_time}${event.end_time ? ` to ${event.end_time}` : ''}` : ''}
                    </span>
                    <span className="block text-sm font-medium leading-snug">{event.title.replace(' · ', ' ')}</span>
                    <span className="block text-xs text-muted">{event.subtitle.split(' · ').join(', ')}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
