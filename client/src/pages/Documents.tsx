import { ClipboardCheck, Download, FileText, Trophy } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Reveal, RevealItem } from '../components/motion';
import { IconButton, SearchField } from '../components/parts';
import { IconChip, glow } from '../components/Tile';
import { Alert, Button, LoadingBlock, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';
import { MARK } from '../lib/tones';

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
      ['Date', 'Subject', 'Topic', 'Status'],
      ...rows.map((row) => [row.session_date, row.code, (row.topic ?? '').replace(/"/g, '""'), row.status]),
    ]
      .map((line) => line.map((cell) => `"${/^[=+\-@]/.test(cell) ? `'${cell}` : cell}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'my-attendance.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  const [query, setQuery] = useState('');
  const files = (resources.data?.resources ?? []).filter((row) => `${row.title} ${row.code} ${row.file_name}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <div>
      <h1 className="text-3xl font-semibold">Documents</h1>
      <p className="mt-0.5 text-muted">Your official papers and every note shared with you.</p>

      <Reveal className="mt-5 grid gap-5 md:grid-cols-2">
        <RevealItem className="sheet glow flex flex-wrap items-center gap-5 p-6" style={glow('amber')}>
          <Trophy size={26} strokeWidth={1.5} color={MARK.amber} aria-hidden />
          <div className="min-w-40 flex-1">
            <h2 className="text-lg font-semibold">Result sheet</h2>
            <p className="text-sm text-muted">Your published marks.</p>
          </div>
          <Button variant="secondary" onClick={() => void api.download('/results/me/pdf', 'result-sheet.pdf')}>
            <Download size={17} aria-hidden />
            PDF
          </Button>
        </RevealItem>
        <RevealItem className="sheet glow flex flex-wrap items-center gap-5 p-6" style={glow('green')}>
          <ClipboardCheck size={26} strokeWidth={1.5} color={MARK.green} aria-hidden />
          <div className="min-w-40 flex-1">
            <h2 className="text-lg font-semibold">Attendance report</h2>
            <p className="text-sm text-muted">Every class marked for you.</p>
          </div>
          <span className="flex gap-2">
            <Button variant="secondary" onClick={() => void api.download('/attendance/me/pdf', 'attendance-report.pdf')}>
              <Download size={17} aria-hidden />
              PDF
            </Button>
            <Button variant="secondary" onClick={downloadAttendance} disabled={!attendance.data}>
              CSV
            </Button>
          </span>
        </RevealItem>
      </Reveal>

      <div className="mb-3 mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Subject notes</h2>
        <SearchField aria-label="Search notes" placeholder="Title or subject" value={query} onChange={(event) => setQuery(event.target.value)} className="w-full sm:w-72" />
      </div>
      {resources.loading ? <LoadingBlock /> : null}
      {resources.error ? <Alert>{resources.error}</Alert> : null}
      {resources.data && files.length === 0 ? <p className="text-muted">{query ? 'No note matches your search.' : 'Your teachers have not shared notes yet.'}</p> : null}
      <Reveal key={resources.data ? 'files' : 'waiting'} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {files.map((resource) => (
          <RevealItem key={resource.id} className="sheet flex items-center gap-4 p-4">
            <IconChip icon={FileText} tone="blue" className="h-11 w-11" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium" title={resource.title}>
                {resource.title}
              </p>
              <p className="truncate text-xs text-muted">
                {resource.code}, {sizeOf(resource.size_bytes)}, {formatDate(resource.created_at)}
              </p>
            </div>
            <IconButton label={`Download ${resource.title}`} icon={Download} onClick={() => void api.download(`/resources/${resource.id}/download`, resource.file_name)} />
          </RevealItem>
        ))}
      </Reveal>

      <h2 className="mb-3 mt-8 text-lg font-semibold">Feedback on your work</h2>
      {assignments.error ? <Alert>{assignments.error}</Alert> : null}
      {assignments.data && reviewed.length === 0 ? <p className="text-muted">Feedback appears here after your teacher marks your work.</p> : null}
      <div className="grid gap-4 md:grid-cols-2">
        {reviewed.map((row) => (
          <Link key={row.id} to={`/assignments/${row.id}`} className="sheet lift block p-5">
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-medium leading-snug">{row.title}</span>
              <span className="shrink-0 font-semibold tabular-nums">
                {row.marks}
                <span className="text-sm font-normal text-muted"> / {row.max_marks}</span>
              </span>
            </p>
            <p className="mt-2 text-sm text-slate-700">{row.feedback || 'No written feedback.'}</p>
            <p className="mt-3 text-xs text-muted">{row.code}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
