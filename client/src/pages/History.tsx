import { api } from '../lib/api';
import { Alert, Badge, Card, CardHeader, EmptyState, LoadingBlock, PageHeader, Table, Td, Th, useAsync } from '../components/ui';

interface HistoryRow {
  code: string;
  title: string;
  credits: number;
  semester: number;
  academic_year: string;
  status: string;
  average_marks: number | null;
  sessions: number;
}

export default function HistoryPage() {
  const { data, loading, error } = useAsync(() => api.get<{ history: HistoryRow[] }>('/reports/my-history'), []);
  const rows = data?.history ?? [];
  const credits = rows.reduce((sum, row) => sum + row.credits, 0);
  const withMarks = rows.filter((row) => row.average_marks !== null);
  const average =
    withMarks.length > 0 ? withMarks.reduce((sum, row) => sum + Number(row.average_marks), 0) / withMarks.length : null;

  return (
    <div>
      <PageHeader title="Academic history" description="Your enrolled courses, credits and reviewed marks by semester." />
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-slate-500">Courses</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{rows.length}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-slate-500">Credits</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{credits}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-slate-500">Average of reviewed marks</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{average === null ? '—' : average.toFixed(1)}</p>
        </Card>
      </div>

      <Card>
        <CardHeader title="Course records" subtitle="Marks shown are from teacher-reviewed submissions only." />
        {rows.length === 0 && !loading ? (
          <EmptyState title="No academic records" description="Enrolments and reviewed submissions appear here." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Semester</Th>
                <Th>Course</Th>
                <Th>Credits</Th>
                <Th>Sessions marked</Th>
                <Th>Average marks</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.code}-${row.semester}`}>
                  <Td className="text-xs">
                    Sem {row.semester} · {row.academic_year}
                  </Td>
                  <Td>
                    <p className="font-medium text-slate-800">{row.code}</p>
                    <p className="text-xs text-slate-500">{row.title}</p>
                  </Td>
                  <Td>{row.credits}</Td>
                  <Td>{row.sessions}</Td>
                  <Td>{row.average_marks === null ? '—' : Number(row.average_marks).toFixed(1)}</Td>
                  <Td>
                    <Badge tone={row.status === 'active' ? 'blue' : 'green'}>{row.status}</Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
