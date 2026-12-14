import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { Alert, Button, Card, CardHeader, Field, Input, LoadingBlock, PageHeader, useAsync } from '../components/ui';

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
      setMessage('Settings saved. The sidebar and new documents use these values.');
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

  return (
    <div>
      <PageHeader
        title="System settings"
        description="Institution identity and academic defaults used across the LMS. Secrets and API keys stay in the server environment."
      />
      <form onSubmit={save} className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Institution and academic defaults" subtitle="Changes are audited with the previous value." />
          <div className="space-y-4 p-5">
            {problem ? <Alert>{problem}</Alert> : null}
            {message ? <Alert tone="green">{message}</Alert> : null}
            {FIELDS.map((field) => (
              <Field key={field.key} label={field.label} hint={field.hint}>
                <Input
                  type={field.type}
                  min={field.min}
                  max={field.max}
                  value={String(draft[field.key])}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      [field.key]:
                        field.type === 'number' ? Number(event.target.value) : event.target.value,
                    })
                  }
                  required
                />
              </Field>
            ))}
            <Button type="submit" loading={busy}>
              Save settings
            </Button>
          </div>
        </Card>

        <Card>
          <CardHeader title="What stays on the server" />
          <ul className="space-y-2 px-5 py-4 text-sm text-slate-600">
            <li>Database connection string</li>
            <li>JWT signing secret</li>
            <li>AI service URL and shared key</li>
            <li>Language-model API keys</li>
            <li>Upload directory and size limit</li>
          </ul>
          <p className="border-t border-slate-100 px-5 py-4 text-xs text-slate-500">
            These values are read from the server environment file. They are never sent to the browser.
          </p>
        </Card>
      </form>
    </div>
  );
}
