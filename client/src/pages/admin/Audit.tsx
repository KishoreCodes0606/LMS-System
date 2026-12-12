import { api } from '../../lib/api';
import { Alert, Card, CardHeader, EmptyState, LoadingBlock, PageHeader, Table, Td, Th, useAsync } from '../../components/ui';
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

export default function AuditPage() {
  const { data, loading, error } = useAsync(() => api.get<{ logs: Log[] }>('/reports/audit-log?limit=200'), []);
  return (
    <div>
      <PageHeader
        title="Audit log"
        description="Sensitive actions: role changes, attendance edits, grade changes, exports and account changes."
      />
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      <Card>
        <CardHeader title="Latest 200 events" />
        {(data?.logs.length ?? 0) === 0 && !loading ? <EmptyState title="No audit events" /> : null}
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
