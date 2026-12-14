import { useState } from 'react';
import { api } from '../../lib/api';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  LoadingBlock,
  PageHeader,
  Select,
  Table,
  Td,
  Th,
  useAsync,
} from '../../components/ui';
import { formatDateTime } from '../../lib/format';

interface Log {
  id: number;
  action: string;
  target_type: string;
  target_id: string | null;
  summary: string | null;
  created_at: string;
  actor: string | null;
}

const ACTIONS = ['create', 'update', 'delete', 'publish', 'unpublish', 'draft', 'activate', 'login'];
const TARGETS = [
  'users',
  'user',
  'course',
  'exam',
  'announcement',
  'settings',
  'semester',
  'section',
  'programme',
  'batch',
  'timetable',
  'attendance',
  'grade',
];

export default function AuditPage() {
  const [action, setAction] = useState('');
  const [target, setTarget] = useState('');
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState({ action: '', target: '', query: '' });

  const { data, loading, error } = useAsync(() => {
    const params = new URLSearchParams({ limit: '200' });
    if (submitted.action) params.set('action', submitted.action);
    if (submitted.target) params.set('target_type', submitted.target);
    if (submitted.query.trim()) params.set('q', submitted.query.trim());
    return api.get<{ logs: Log[] }>(`/reports/audit-log?${params.toString()}`);
  }, [submitted.action, submitted.target, submitted.query]);

  const filtered = submitted.action || submitted.target || submitted.query;

  return (
    <div>
      <PageHeader
        title="Audit log"
        description="Sensitive actions: role changes, attendance edits, grade changes, publication, settings and account changes."
      />
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      <Card>
        <CardHeader
          title={filtered ? 'Filtered events' : 'Latest 200 events'}
          subtitle="Search by administrator, summary text or record id."
        />
        <form
          className="grid gap-3 border-b border-slate-100 px-5 py-4 sm:grid-cols-2 lg:grid-cols-[160px_180px_1fr_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            setSubmitted({ action, target, query });
          }}
        >
          <Select value={action} onChange={(event) => setAction(event.target.value)} aria-label="Filter by action">
            <option value="">All actions</option>
            {ACTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
          <Select value={target} onChange={(event) => setTarget(event.target.value)} aria-label="Filter by record type">
            <option value="">All record types</option>
            {TARGETS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
          <Input
            placeholder="Search actor, summary or record id"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search audit log"
          />
          <div className="flex gap-2">
            <Button type="submit">Apply</Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setAction('');
                setTarget('');
                setQuery('');
                setSubmitted({ action: '', target: '', query: '' });
              }}
            >
              Clear
            </Button>
          </div>
        </form>
        {(data?.logs.length ?? 0) === 0 && !loading ? <EmptyState title="No matching audit events" /> : null}
        {data && data.logs.length > 0 ? (
          <Table>
            <thead>
              <tr>
                <Th>Time</Th>
                <Th>Actor</Th>
                <Th>Action</Th>
                <Th>Target</Th>
                <Th>Summary</Th>
              </tr>
            </thead>
            <tbody>
              {data.logs.map((log) => (
                <tr key={log.id}>
                  <Td className="whitespace-nowrap text-xs">{formatDateTime(log.created_at)}</Td>
                  <Td className="text-xs">{log.actor ?? 'System'}</Td>
                  <Td className="text-xs font-medium text-slate-800">{log.action}</Td>
                  <Td className="text-xs">
                    {log.target_type}
                    {log.target_id ? ` #${log.target_id}` : ''}
                  </Td>
                  <Td className="text-xs text-slate-500">{log.summary || '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : null}
      </Card>
    </div>
  );
}
