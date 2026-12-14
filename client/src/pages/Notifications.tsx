import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  LoadingBlock,
  PageHeader,
  useAsync,
} from '../components/ui';
import { formatDateTime } from '../lib/format';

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

const TYPE_LABEL: Record<string, string> = {
  announcement: 'Announcement',
  assignment_new: 'Assignment',
  assignment_graded: 'Evaluation',
  exam_scheduled: 'Examination',
  resource_new: 'Study material',
};

function typeLabel(type: string): string {
  return TYPE_LABEL[type] ?? 'Update';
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

  return (
    <div>
      <PageHeader
        title="Notifications"
        description="Academic updates for you. Only you can see and clear these notices."
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setFilter(filter === 'all' ? 'unread' : 'all')}
            >
              {filter === 'all' ? 'Show unread only' : 'Show all'}
            </Button>
            <Button size="sm" onClick={() => void markAll()} loading={busy === 'all'} disabled={!data?.unread}>
              Mark all read
            </Button>
          </>
        }
      />

      {problem ? <Alert>{problem}</Alert> : null}
      {error ? <Alert>{error}</Alert> : null}
      {loading ? <LoadingBlock /> : null}

      <Card className="mt-4">
        <CardHeader
          title={filter === 'all' ? 'All notifications' : 'Unread notifications'}
          subtitle={data ? `${data.unread} unread of ${rows.length} shown` : undefined}
        />
        {!loading && visible.length === 0 ? (
          <EmptyState
            title={filter === 'all' ? 'No notifications yet' : 'Nothing unread'}
            description="New assignments, evaluations, notices and exam dates appear here."
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map((row) => (
              <li
                key={row.id}
                className={`flex flex-wrap items-start justify-between gap-3 px-5 py-4 ${row.read_at ? '' : 'bg-brand-50/40'}`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={row.read_at ? 'slate' : 'blue'}>{typeLabel(row.type)}</Badge>
                    {row.course_code ? <span className="text-xs text-slate-500">{row.course_code}</span> : null}
                    <span className="text-xs text-slate-400">{formatDateTime(row.created_at)}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-slate-800">{row.title}</p>
                  {row.body ? <p className="mt-0.5 text-sm text-slate-600">{row.body}</p> : null}
                  {row.link ? (
                    <a href={row.link} className="mt-1 inline-block text-xs font-medium text-brand-600 hover:underline">
                      Open
                    </a>
                  ) : null}
                </div>
                {row.read_at ? (
                  <span className="text-xs text-slate-400">Read</span>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void markRead(row.id)}
                    loading={busy === row.id}
                  >
                    Mark read
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
