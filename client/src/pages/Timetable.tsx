import { api } from '../lib/api';
import { Alert, Badge, Card, CardHeader, EmptyState, LoadingBlock, PageHeader, useAsync } from '../components/ui';
import { DAY_NAMES } from '../lib/format';
import { useAuth } from '../lib/auth';

interface Slot {
  id: number;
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
  const { data, loading, error } = useAsync(() => api.get<{ timetable: Slot[] }>('/timetable'), []);
  const slots = data?.timetable ?? [];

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
      />
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {!loading && !error && slots.length === 0 ? (
        <Card>
          <EmptyState title="No timetable entries" description="An administrator or HOD adds class slots for each section." />
        </Card>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {DAY_NAMES.map((day, index) => {
          const daySlots = slots.filter((slot) => slot.day_of_week === index + 1);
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
                  </div>
                ))}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
