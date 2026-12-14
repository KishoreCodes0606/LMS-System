import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Alert, Badge, Card, CardHeader, EmptyState, LoadingBlock, PageHeader, Select, useAsync } from '../components/ui';
import { formatDate } from '../lib/format';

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

const TYPE_TONE: Record<Event['type'], 'blue' | 'purple' | 'amber' | 'green' | 'slate'> = {
  class: 'blue',
  exam: 'purple',
  quiz: 'green',
  assignment: 'amber',
  announcement: 'slate',
};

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
  const [type, setType] = useState('');
  const [view, setView] = useState<'month' | 'week'>('month');
  const [selected, setSelected] = useState<string | null>(iso(new Date()));

  const rangeStart = view === 'month' ? monthStart(cursor) : addDays(cursor, -cursor.getDay() + 1);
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

  return (
    <div>
      <PageHeader
        title="Academic calendar"
        description="Classes, examinations, quizzes, deadlines and notices from your own records."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={type} onChange={(event) => setType(event.target.value)} aria-label="Filter by type">
              <option value="">All events</option>
              {Object.entries(TYPE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
            <Select value={view} onChange={(event) => setView(event.target.value as 'month' | 'week')} aria-label="View">
              <option value="month">Month</option>
              <option value="week">Week</option>
            </Select>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
            onClick={() => setCursor(view === 'month' ? new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1) : addDays(cursor, -7))}
          >
            ←
          </button>
          <p className="text-sm font-medium text-slate-800">
            {view === 'month'
              ? cursor.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
              : `${formatDate(iso(rangeStart))} – ${formatDate(iso(rangeEnd))}`}
          </p>
          <button
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
            onClick={() => setCursor(view === 'month' ? new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1) : addDays(cursor, 7))}
          >
            →
          </button>
          <button className="rounded-lg px-2 py-1.5 text-xs text-brand-600 hover:underline" onClick={() => { setCursor(monthStart(new Date())); setSelected(iso(new Date())); }}>
            Today
          </button>
        </div>
      </div>

      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <div className="grid grid-cols-7 border-b border-slate-100 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
              <div key={day} className="py-2">{day}</div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day) => {
              const key = iso(day);
              const dayEvents = forDay(key);
              const inRange = view === 'week' || day.getMonth() === cursor.getMonth();
              return (
                <button
                  key={key}
                  onClick={() => setSelected(key)}
                  className={`min-h-[84px] border-b border-r border-slate-100 p-1.5 text-left align-top transition hover:bg-slate-50 ${
                    selected === key ? 'bg-brand-50/70' : ''
                  } ${inRange ? '' : 'opacity-40'}`}
                >
                  <span className={`text-xs ${key === iso(new Date()) ? 'rounded-full bg-brand-600 px-1.5 py-0.5 text-white' : 'text-slate-600'}`}>
                    {day.getDate()}
                  </span>
                  <span className="mt-1 block space-y-0.5">
                    {dayEvents.slice(0, 2).map((event) => (
                      <span
                        key={event.id}
                        className={`block truncate rounded px-1 py-0.5 text-[10px] ${
                          event.type === 'exam'
                            ? 'bg-violet-50 text-violet-700'
                            : event.type === 'assignment'
                              ? 'bg-amber-50 text-amber-700'
                              : event.type === 'quiz'
                                ? 'bg-emerald-50 text-emerald-700'
                                : event.type === 'class'
                                  ? 'bg-brand-50 text-brand-700'
                                  : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {event.start_time ? `${event.start_time} ` : ''}{event.title}
                      </span>
                    ))}
                    {dayEvents.length > 2 ? <span className="block text-[10px] text-slate-400">+{dayEvents.length - 2} more</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card>
          <CardHeader title={selected ? formatDate(selected) : 'Choose a day'} subtitle={`${selected ? forDay(selected).length : 0} event(s)`} />
          {!selected || forDay(selected).length === 0 ? (
            <EmptyState title="No events" description="Pick another day, or check the weekly timetable." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {forDay(selected).map((event) => (
                <li key={event.id} className="px-5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge tone={TYPE_TONE[event.type]}>{TYPE_LABEL[event.type]}</Badge>
                        {event.start_time ? (
                          <span className="text-xs text-slate-500">
                            {event.start_time}
                            {event.end_time ? `–${event.end_time}` : ''}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm font-medium text-slate-800">{event.title}</p>
                      <p className="text-xs text-slate-500">{event.subtitle}</p>
                    </div>
                    <Link to={event.link} className="text-xs font-medium text-brand-600 hover:underline">
                      Open
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <p className="mt-3 text-xs text-slate-400">
        Classes come from the published timetable, examinations only when published, and quizzes only after publication.
      </p>
    </div>
  );
}
