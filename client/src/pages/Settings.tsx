import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Field, Input, LoadingBlock, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';

interface Settings {
  institution_name: string;
  institution_short: string;
  institution_location: string;
  attendance_warning_percent: number;
  default_exam_duration: number;
  default_exam_max_marks: number;
}

const FIELDS: Array<{
  key: keyof Settings;
  label: string;
  hint: string;
  type: 'text' | 'number';
  min?: number;
  max?: number;
}> = [
  { key: 'institution_name', label: 'Institution name', hint: 'Shown on documents and report headers.', type: 'text' },
  { key: 'institution_short', label: 'Short name', hint: 'Shown under SmartLearn in the sidebar.', type: 'text' },
  { key: 'institution_location', label: 'Location', hint: 'City and state for document headers.', type: 'text' },
  {
    key: 'attendance_warning_percent',
    label: 'Attendance warning (%)',
    hint: 'Students below this value get an advice note in their insights.',
    type: 'number',
    min: 1,
    max: 100,
  },
  {
    key: 'default_exam_duration',
    label: 'Default exam duration (minutes)',
    hint: 'Pre-filled when an examination is created.',
    type: 'number',
    min: 15,
    max: 300,
  },
  {
    key: 'default_exam_max_marks',
    label: 'Default exam maximum marks',
    hint: 'Pre-filled when an examination is created.',
    type: 'number',
    min: 1,
    max: 500,
  },
];

export default function SettingsPage() {
  const { data, loading, error, reload } = useAsync(() => api.get<{ settings: Settings }>('/settings'), []);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (data?.settings) setDraft(data.settings);
  }, [data]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setBusy(true);
    setProblem(null);
    setMessage(null);
    try {
      const result = await api.put<{ settings: Settings }>('/settings', draft);
      setDraft(result.settings);
      setMessage('Settings saved.');
      reload();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingBlock />;
  if (error) return <Alert>{error}</Alert>;
  if (!draft) return null;

  const input = (field: (typeof FIELDS)[number]) => (
    <Field key={field.key} label={field.label} hint={field.hint}>
      <Input
        type={field.type}
        min={field.min}
        max={field.max}
        value={String(draft[field.key])}
        onChange={(event) => setDraft({ ...draft, [field.key]: field.type === 'number' ? Number(event.target.value) : event.target.value })}
        required
      />
    </Field>
  );
  const changed = JSON.stringify(draft) !== JSON.stringify(data?.settings);

  return (
    <form onSubmit={save} className="mx-auto max-w-4xl">
      <h1 className="text-3xl font-semibold">Settings</h1>
      <p className="mt-0.5 text-muted">College details and the rules used across SmartLearn.</p>
      <div className="mt-4 space-y-2">
        {problem ? <Alert>{problem}</Alert> : null}
        {message && !changed ? <Alert tone="green">{message}</Alert> : null}
      </div>

      <section className="sheet mt-4">
        <div className="deep p-6">
          <p className="text-xs text-[#b4c0ec]">How it looks on documents</p>
          <p className="mt-2 text-2xl font-semibold leading-tight tracking-tight">{draft.institution_name || 'Institution name'}</p>
          <p className="text-[#c9d2f4]">{draft.institution_location}</p>
        </div>
        <div className="grid gap-5 p-6 sm:grid-cols-2">{FIELDS.slice(0, 3).map(input)}</div>
      </section>

      <section className="sheet mt-5 p-6">
        <h2 className="font-semibold">Required attendance</h2>
        <div className="mt-4 grid items-center gap-6 sm:grid-cols-[auto_1fr]">
          <p className="text-6xl font-semibold tabular-nums leading-none tracking-tight">{draft.attendance_warning_percent}%</p>
          <label className="block">
            <span className="text-sm text-muted">Students under this see how many classes they need to attend.</span>
            <input
              type="range"
              min={40}
              max={100}
              value={draft.attendance_warning_percent}
              onChange={(event) => setDraft({ ...draft, attendance_warning_percent: Number(event.target.value) })}
              className="mt-3 h-8 w-full accent-[var(--action)]"
            />
          </label>
        </div>
      </section>

      <section className="sheet mt-5 p-6">
        <h2 className="mb-4 font-semibold">New exams start with</h2>
        <div className="grid gap-5 sm:grid-cols-2">{FIELDS.slice(4).map(input)}</div>
      </section>

      <p className="mt-5 text-sm text-muted">Database access, signing keys and AI keys are set on the server and never appear in the browser.</p>
      <div className={cn('sticky bottom-20 z-10 mt-5 flex justify-end gap-2 rounded-2xl p-3 transition lg:bottom-4', changed && 'bg-sheet shadow-float')}>
        {changed ? (
          <Button type="button" variant="secondary" onClick={() => setDraft(data!.settings)}>
            Undo changes
          </Button>
        ) : null}
        <Button type="submit" loading={busy} disabled={!changed}>
          Save settings
        </Button>
      </div>
    </form>
  );
}
