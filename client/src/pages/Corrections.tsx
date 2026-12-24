import { MoveRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Reveal, RevealItem, Segmented } from '../components/motion';
import { Alert, Badge, Button, EmptyState, Field, Input, LoadingBlock, Select, Textarea, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { confirmAction } from '../lib/confirm';
import { formatDateTime } from '../lib/format';

interface Request {
  id: number;
  kind: 'attendance' | 'exam' | 'assignment' | 'quiz';
  label: string;
  message: string;
  value_before: string | null;
  value_after: string | null;
  value_now?: string | null;
  max_marks?: number | null;
  status: 'open' | 'accepted' | 'declined';
  reply: string | null;
  created_at: string;
  decided_at: string | null;
  code: string;
  course_title: string;
  section_name: string;
  student_name: string;
  institutional_id: string;
  decided_by_name: string | null;
}

const STATE = { open: { tone: 'amber', label: 'Waiting' }, accepted: { tone: 'green', label: 'Corrected' }, declined: { tone: 'slate', label: 'Not changed' } } as const;

/** A student's own requests, or the ones a teacher has to answer. */
export default function CorrectionsPage() {
  const { user } = useAuth();
  const student = user?.role === 'student';
  const { data, loading, error, reload } = useAsync(() => api.get<{ requests: Request[] }>('/corrections'), []);
  const [view, setView] = useState<'open' | 'answered'>('open');
  const requests = data?.requests ?? [];
  const waiting = requests.filter((row) => row.status === 'open').length;
  const shown = student ? requests : requests.filter((row) => (row.status === 'open') === (view === 'open'));

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Corrections</h1>
          <p className="mt-0.5 text-muted">
            {student ? 'What you asked your teachers to correct, and what they answered.' : 'Students who say that a mark or an attendance record is wrong. You decide.'}
          </p>
        </div>
        {student ? null : (
          <Segmented
            id="corrections"
            label="Requests"
            value={view}
            onChange={setView}
            options={[
              { id: 'open', label: 'Waiting', count: waiting },
              { id: 'answered', label: 'Answered' },
            ]}
          />
        )}
      </div>
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {loading && !data ? <LoadingBlock /> : null}
      {data && !shown.length ? (
        <div className="sheet mt-5">
          <EmptyState
            title={student ? 'You have not asked for a correction' : view === 'open' ? 'Nothing is waiting' : 'Nothing answered yet'}
            description={student ? 'If a mark or an attendance record is wrong, use the message sign beside it in Attendance, Result sheet, Assignments or Quizzes.' : undefined}
          />
        </div>
      ) : null}
      <Reveal key={view} className="mt-5 grid items-start gap-4 lg:grid-cols-2">
        {shown.map((row) => (
          <RevealItem key={row.id} className="sheet p-5">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold leading-snug">{student ? row.label : row.student_name}</h2>
                <p className="text-xs text-muted">{student ? `${row.course_title}, ${row.code}` : `${row.institutional_id}. ${row.label}, ${row.code} section ${row.section_name}`}</p>
              </div>
              <Badge tone={STATE[row.status].tone}>{STATE[row.status].label}</Badge>
            </div>
            <p className="mt-4 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">Recorded</span>
              <span className="font-semibold first-letter:uppercase">{row.value_before ?? 'nothing'}</span>
              {row.status === 'accepted' ? (
                <>
                  <MoveRight size={16} className="text-muted" aria-label="changed to" />
                  <span className="font-semibold text-green-ink first-letter:uppercase">{row.value_after}</span>
                </>
              ) : null}
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{row.message}</p>
            <p className="mt-2 text-xs text-muted">Asked {formatDateTime(row.created_at)}</p>
            {row.decided_at ? (
              <div className="mt-4 border-t border-rule pt-3 text-sm">
                {row.reply ? <p className="whitespace-pre-wrap">{row.reply}</p> : null}
                <p className="mt-1 text-xs text-muted">
                  {row.decided_by_name}, {formatDateTime(row.decided_at)}
                </p>
              </div>
            ) : student ? (
              <Withdraw id={row.id} onDone={reload} />
            ) : (
              <Decide row={row} onDone={reload} />
            )}
          </RevealItem>
        ))}
      </Reveal>
    </div>
  );
}

function Withdraw({ id, onDone }: { id: number; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-3">
      {error ? <Alert>{error}</Alert> : null}
      <Button
        size="sm"
        variant="secondary"
        onClick={async () => {
          if (!(await confirmAction({ title: 'Take this request back?', body: 'Your teacher will not see it any more.', action: 'Take back' }))) return;
          await api.del(`/corrections/${id}`).then(onDone, (err: Error) => setError(err.message));
        }}
      >
        Take back
      </Button>
    </div>
  );
}

function Decide({ row, onDone }: { row: Request; onDone: () => void }) {
  const [value, setValue] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const changed = row.value_now !== row.value_before;

  async function answer(accept: boolean) {
    setBusy(accept ? 'yes' : 'no');
    setError(null);
    try {
      await api.post(`/corrections/${row.id}/decide`, { accept, reply, ...(value === '' ? {} : { value }) });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  }

  return (
    <div className="mt-4 space-y-3 border-t border-rule pt-4">
      {row.kind === 'quiz' ? (
        <p className="text-sm text-muted">
          {changed ? `The score is now ${row.value_now}. Accept to tell the student.` : 'A quiz score is the sum of its answers. '}
          {changed ? null : (
            <Link to="/quiz" className="font-medium text-action">
              Open the quiz, correct the answer, then come back.
            </Link>
          )}
        </p>
      ) : row.kind === 'attendance' ? (
        <Field label="Correct attendance">
          <Select value={value} onChange={(event) => setValue(event.target.value)}>
            <option value="">Choose</option>
            {['present', 'late', 'excused', 'absent']
              .filter((status) => status !== row.value_now)
              .map((status) => (
                <option key={status} value={status}>
                  {status[0].toUpperCase() + status.slice(1)}
                </option>
              ))}
          </Select>
        </Field>
      ) : (
        <Field label={`Correct marks, out of ${row.max_marks}`}>
          <Input type="number" min={0} max={row.max_marks ?? undefined} step="0.5" value={value} onChange={(event) => setValue(event.target.value)} />
        </Field>
      )}
      <Field label="Answer to the student" hint="Needed when you keep the record as it is">
        <Textarea rows={2} maxLength={1000} value={reply} onChange={(event) => setReply(event.target.value)} />
      </Field>
      {error ? <Alert>{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button loading={busy === 'yes'} disabled={busy !== null || (row.kind === 'quiz' ? !changed : value === '')} onClick={() => answer(true)}>
          Correct the record
        </Button>
        <Button variant="secondary" loading={busy === 'no'} disabled={busy !== null || reply.trim().length < 3} onClick={() => answer(false)}>
          Keep it as it is
        </Button>
      </div>
    </div>
  );
}
