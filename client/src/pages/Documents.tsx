import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Alert, Button, Card, CardHeader, EmptyState, LoadingBlock, PageHeader, Table, Td, Th, useAsync } from '../components/ui';
import { formatDate } from '../lib/format';

interface Resource {
  id: number;
  title: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number;
  created_at: string;
  code: string;
  course_title: string;
  uploader_name: string;
}

interface Assignment {
  id: number;
  title: string;
  code: string;
  max_marks: number;
  submission_status?: string | null;
  marks?: number | null;
  feedback?: string | null;
  due_at: string;
}

interface AttendanceHistory {
  history: Array<{ status: string; session_date: string; topic: string | null; code: string; title: string }>;
}

function sizeOf(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function DocumentsPage() {
  // The resources API needs a course id, so ask for each enrolled course and
  // combine the lists. The server still applies the audience rule per course.
  const resources = useAsync(async () => {
    const { courses } = await api.get<{ courses: Array<{ id: number; code: string }> }>('/courses');
    const lists = await Promise.all(
      courses.map(async (course) => {
        const result = await api.get<{ resources: Array<Omit<Resource, 'code'>> }>(
          `/resources?course_id=${course.id}`,
        );
        return result.resources.map((resource) => ({ ...resource, code: course.code }));
      }),
    );
    return { resources: lists.flat() };
  }, []);
  const assignments = useAsync(() => api.get<{ assignments: Assignment[] }>('/assignments'), []);
  const attendance = useAsync(() => api.get<AttendanceHistory>('/attendance/me'), []);

  const reviewed = (assignments.data?.assignments ?? []).filter((row) => row.submission_status === 'reviewed');

  function downloadAttendance() {
    const rows = attendance.data?.history ?? [];
    const csv = [
      ['Date', 'Course', 'Topic', 'Status'],
      ...rows.map((row) => [row.session_date, row.code, (row.topic ?? '').replace(/"/g, '""'), row.status]),
    ]
      .map((line) => line.map((cell) => `"${cell}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'my-attendance.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <PageHeader
        title="My documents"
        description="Your own materials, feedback, attendance report and result sheet. Files from other students are never shown."
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-sm font-semibold text-slate-900">Result sheet</p>
          <p className="mt-1 text-xs text-slate-500">Open your published marks, then print or save as PDF from the browser.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/results">
              <Button size="sm" variant="secondary">Open result sheet</Button>
            </Link>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void api.download('/results/me/pdf', 'result-sheet.pdf')}
            >
              Download PDF
            </Button>
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-sm font-semibold text-slate-900">Attendance report</p>
          <p className="mt-1 text-xs text-slate-500">Download your own marked sessions as a CSV file.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={downloadAttendance} disabled={!attendance.data}>
              Download CSV
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void api.download('/attendance/me/pdf', 'attendance-report.pdf')}
            >
              Download PDF
            </Button>
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-sm font-semibold text-slate-900">Academic notices</p>
          <p className="mt-1 text-xs text-slate-500">Institution, department and course announcements.</p>
          <Link to="/announcements">
            <Button size="sm" className="mt-3" variant="secondary">Open notices</Button>
          </Link>
        </Card>
      </div>

      <Card className="mb-4">
        <CardHeader title="Course materials" subtitle="Only resources for your enrolled courses" />
        {resources.loading ? <LoadingBlock /> : null}
        {resources.error ? <Alert>{resources.error}</Alert> : null}
        {(resources.data?.resources ?? []).length === 0 && !resources.loading ? (
          <EmptyState title="No materials" description="Your teachers have not uploaded files yet." />
        ) : null}
        {(resources.data?.resources ?? []).length > 0 ? (
          <Table className="min-w-[640px]">
            <thead>
              <tr>
                <Th>Title</Th>
                <Th>Course</Th>
                <Th>Size</Th>
                <Th>Uploaded</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {(resources.data?.resources ?? []).map((resource) => (
                <tr key={resource.id}>
                  <Td>
                    <p className="font-medium text-slate-800">{resource.title}</p>
                    <p className="text-xs text-slate-500">{resource.file_name}</p>
                  </Td>
                  <Td className="text-xs">{resource.code}</Td>
                  <Td className="text-xs">{sizeOf(resource.size_bytes)}</Td>
                  <Td className="text-xs">{formatDate(resource.created_at)}</Td>
                  <Td>
                    <button
                      className="text-xs font-medium text-brand-600 hover:underline"
                      onClick={() => void api.download(`/resources/${resource.id}/download`, resource.file_name)}
                    >
                      Download
                    </button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : null}
      </Card>

      <Card>
        <CardHeader title="Assignment feedback" subtitle="Teacher-reviewed submissions only" />
        {assignments.loading ? <LoadingBlock /> : null}
        {assignments.error ? <Alert>{assignments.error}</Alert> : null}
        {reviewed.length === 0 && !assignments.loading ? (
          <EmptyState title="No reviewed work" description="Feedback appears after your teacher marks a submission." />
        ) : null}
        {reviewed.length > 0 ? (
          <Table className="min-w-[640px]">
            <thead>
              <tr>
                <Th>Assignment</Th>
                <Th>Course</Th>
                <Th>Marks</Th>
                <Th>Feedback</Th>
              </tr>
            </thead>
            <tbody>
              {reviewed.map((row) => (
                <tr key={row.id}>
                  <Td>
                    <Link to={`/assignments/${row.id}`} className="font-medium text-slate-800 hover:text-brand-700">
                      {row.title}
                    </Link>
                    <p className="text-xs text-slate-500">Due {formatDate(row.due_at)}</p>
                  </Td>
                  <Td className="text-xs">{row.code}</Td>
                  <Td className="text-xs">{row.marks ?? '—'} / {row.max_marks}</Td>
                  <Td className="max-w-sm text-xs text-slate-500">{row.feedback || '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : null}
      </Card>
    </div>
  );
}
