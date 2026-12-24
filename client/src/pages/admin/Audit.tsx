import { Check, KeyRound, LogIn, Pencil, Plus, Power, Search, Send, Trash2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Reveal, RevealItem } from '../../components/motion';
import { SearchField } from '../../components/parts';
import { IconChip } from '../../components/Tile';
import { Alert, Button, EmptyState, LoadingBlock, Select, useAsync } from '../../components/ui';
import { api } from '../../lib/api';
import type { Tone } from '../../lib/tones';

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

/** The log keeps the first names of these records. */
const recordName = (type: string) => ({ course: 'subject', programme: 'branch', programme_plan: 'branch plan', course_map: 'subject map' })[type] ?? type.replace(/_/g, ' ');

const LOOK: Record<string, { icon: LucideIcon; tone: Tone }> = {
  create: { icon: Plus, tone: 'green' },
  update: { icon: Pencil, tone: 'blue' },
  delete: { icon: Trash2, tone: 'orange' },
  publish: { icon: Send, tone: 'violet' },
  unpublish: { icon: Send, tone: 'amber' },
  activate: { icon: Power, tone: 'green' },
  login: { icon: LogIn, tone: 'sky' },
  submit: { icon: Send, tone: 'orange' },
  start: { icon: Power, tone: 'violet' },
  open: { icon: Power, tone: 'green' },
  close: { icon: Power, tone: 'amber' },
  check_in: { icon: Check, tone: 'green' },
  grade: { icon: Check, tone: 'amber' },
  evaluate: { icon: Check, tone: 'amber' },
  review: { icon: Check, tone: 'violet' },
  reset_password: { icon: KeyRound, tone: 'amber' },
};

/** What a person did, as a verb. An action that is not listed is shown as it is stored. */
const VERB: Record<string, string> = {
  create: 'created',
  update: 'updated',
  delete: 'deleted',
  publish: 'published',
  unpublish: 'unpublished',
  activate: 'activated',
  grade: 'marked',
  evaluate: 'marked',
  start: 'started',
  submit: 'submitted',
  open: 'opened',
  close: 'closed',
  check_in: 'checked in to',
  reset_password: 'reset the password of',
  export: 'downloaded',
  review: 'reviewed',
  attendance_save: 'saved attendance for',
  password_change: 'changed the password of',
  enroll: 'enrolled a student in',
  unenroll: 'removed a student from',
  seed: 'loaded demo data into',
};

function headline(log: Log): string {
  const actor = log.actor ?? 'System';
  if (log.action === 'login') return `${actor} signed in`;
  const record = recordName(log.target_type);
  return `${actor} ${VERB[log.action] ?? log.action.replace(/_/g, ' ')} ${record}${log.target_id ? ` ${log.target_id}` : ''}`;
}

/** A list of changed columns reads as "Changed full name, phone". */
function detail(log: Log): string {
  if (!log.summary || log.action === 'login') return '';
  return /^[a-z_]+(,[a-z_]+)*$/.test(log.summary) ? `Changed ${log.summary.replace(/,/g, ', ').replace(/_/g, ' ')}` : log.summary;
}

const sentence = (value: string) => (value.charAt(0).toUpperCase() + value.slice(1)).replace(/_/g, ' ');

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

  const days = [...new Set((data?.logs ?? []).map((log) => new Date(log.created_at).toDateString()))];

  return (
    <div>
      <h1 className="text-3xl font-semibold">Audit log</h1>
      <p className="mt-0.5 text-muted">Who changed what, and when. Entries cannot be edited.</p>
      <form
        className="sheet mt-5 flex flex-wrap items-center gap-3 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          setSubmitted({ action, target, query });
        }}
      >
        <SearchField aria-label="Search the log" placeholder="Person, record or number" value={query} onChange={(event) => setQuery(event.target.value)} className="min-w-52 flex-1" />
        <Select
          value={action}
          onChange={(event) => {
            setAction(event.target.value);
            setSubmitted({ action: event.target.value, target, query });
          }}
          aria-label="Action"
          className="w-auto!"
        >
          <option value="">All actions</option>
          {ACTIONS.map((value) => (
            <option key={value} value={value}>
              {sentence(recordName(value))}
            </option>
          ))}
        </Select>
        <Select
          value={target}
          onChange={(event) => {
            setTarget(event.target.value);
            setSubmitted({ action, target: event.target.value, query });
          }}
          aria-label="Record type"
          className="w-auto!"
        >
          <option value="">All records</option>
          {TARGETS.map((value) => (
            <option key={value} value={value}>
              {sentence(recordName(value))}
            </option>
          ))}
        </Select>
        <Button type="submit">Search</Button>
        {filtered ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setAction('');
              setTarget('');
              setQuery('');
              setSubmitted({ action: '', target: '', query: '' });
            }}
          >
            Clear
          </Button>
        ) : null}
      </form>
      {loading && !data ? <LoadingBlock /> : null}
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {data?.logs.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title="Nothing matches" description="Try a different person, action or record." />
        </div>
      ) : null}

      <Reveal key={JSON.stringify(submitted) + (data ? 'ready' : '')} className="mt-6 space-y-7">
        {days.map((day) => (
          <RevealItem key={day}>
            <h2 className="mb-2 px-1 text-sm text-muted">{new Date(day).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2>
            <ol className="sheet divide-y divide-rule/70">
              {data!.logs
                .filter((log) => new Date(log.created_at).toDateString() === day)
                .map((log) => {
                  const look = LOOK[log.action] ?? { icon: Search, tone: 'sky' as Tone };
                  return (
                    <li key={log.id} className="flex items-start gap-4 px-5 py-3.5">
                      <IconChip icon={look.icon} tone={look.tone} className="h-9 w-9" />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-medium leading-snug">{headline(log)}</p>
                        {detail(log) ? <p className="break-words text-xs text-muted">{detail(log)}</p> : null}
                      </div>
                      <time dateTime={log.created_at} className="shrink-0 text-xs tabular-nums text-muted">
                        {new Date(log.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                      </time>
                    </li>
                  );
                })}
            </ol>
          </RevealItem>
        ))}
      </Reveal>
      {data?.logs.length === 200 ? <p className="mt-5 text-center text-sm text-muted">Showing the latest 200. Search to find older entries.</p> : null}
    </div>
  );
}
