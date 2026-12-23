import { Bell, Check, FileClock, FileText, ListChecks, Megaphone, NotebookPen, Trophy, type LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Segmented } from '../components/motion';
import { IconButton } from '../components/parts';
import { IconChip } from '../components/Tile';
import { Alert, Button, EmptyState, LoadingBlock, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import type { Tone } from '../lib/tones';

interface NotificationRow {
  id: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  course_code: string | null;
  read_at: string | null;
  created_at: string;
}

const KIND: Record<string, { icon: LucideIcon; tone: Tone }> = {
  announcement: { icon: Megaphone, tone: 'sky' },
  assignment_new: { icon: NotebookPen, tone: 'orange' },
  assignment_graded: { icon: Trophy, tone: 'amber' },
  exam_scheduled: { icon: FileClock, tone: 'pink' },
  resource_new: { icon: FileText, tone: 'blue' },
  quiz_published: { icon: ListChecks, tone: 'violet' },
  quiz_result: { icon: Trophy, tone: 'amber' },
};

function dayLabel(value: string): string {
  const date = new Date(value);
  const start = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(date)) / 86_400_000);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
}

export default function NotificationsPage() {
  const { data, loading, error, reload } = useAsync(
    () => api.get<{ notifications: NotificationRow[]; unread: number }>('/notifications'),
    [],
  );
  const [busy, setBusy] = useState<number | 'all' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const rows = data?.notifications ?? [];
  const visible = useMemo(
    () => (filter === 'unread' ? rows.filter((row) => !row.read_at) : rows),
    [rows, filter],
  );

  async function markRead(id: number) {
    setBusy(id);
    setProblem(null);
    try {
      await api.post(`/notifications/${id}/read`);
      window.dispatchEvent(new Event('smartlearn:notifications'));
      reload();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function markAll() {
    setBusy('all');
    setProblem(null);
    try {
      await api.post('/notifications/read-all');
      window.dispatchEvent(new Event('smartlearn:notifications'));
      reload();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const groups = [...new Set(visible.map((row) => dayLabel(row.created_at)))];

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold">Notifications</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            id="notification-filter"
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { id: 'all', label: 'All' },
              { id: 'unread', label: 'Unread', count: data?.unread ?? 0 },
            ]}
          />
          <Button size="sm" variant="ghost" onClick={() => void markAll()} loading={busy === 'all'} disabled={!data?.unread}>
            Mark all read
          </Button>
        </div>
      </div>
      {problem ? <div className="mt-4"><Alert>{problem}</Alert></div> : null}
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {loading && !data ? <LoadingBlock /> : null}
      {data && visible.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title={filter === 'all' ? 'Nothing yet' : 'You are all caught up'} description="New work, marks, notices and exam dates appear here." />
        </div>
      ) : null}

      {groups.map((group) => (
        <section key={group} className="mt-6">
          <h2 className="mb-2 px-1 text-sm text-muted">{group}</h2>
          <ul className="sheet divide-y divide-rule/70">
            <AnimatePresence initial={false}>
              {visible
                .filter((row) => dayLabel(row.created_at) === group)
                .map((row) => {
                  const kind = KIND[row.type] ?? { icon: Bell, tone: 'sky' as Tone };
                  const text = (
                    <>
                      <span className={cn('block leading-snug', !row.read_at && 'font-semibold')}>{row.title}</span>
                      {row.body ? <span className="mt-0.5 line-clamp-2 block text-sm text-muted">{row.body}</span> : null}
                      <span className="mt-1 block text-xs text-muted">
                        {row.course_code ? `${row.course_code}, ` : ''}
                        {new Date(row.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                      </span>
                    </>
                  );
                  return (
                    <motion.li key={row.id} layout exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22 }} className="relative flex items-start gap-4 px-5 py-4">
                      {row.read_at ? null : <span className="absolute left-1.5 top-7 h-2 w-2 rounded-full bg-action-fill" aria-label="Unread" />}
                      <IconChip icon={kind.icon} tone={kind.tone} />
                      {row.link ? (
                        <Link to={row.link} onClick={() => !row.read_at && void markRead(row.id)} className="min-w-0 flex-1 underline-offset-4 hover:underline">
                          {text}
                        </Link>
                      ) : (
                        <span className="min-w-0 flex-1">{text}</span>
                      )}
                      {row.read_at ? null : <IconButton label="Mark as read" icon={Check} disabled={busy === row.id} onClick={() => void markRead(row.id)} />}
                    </motion.li>
                  );
                })}
            </AnimatePresence>
          </ul>
        </section>
      ))}
    </div>
  );
}
