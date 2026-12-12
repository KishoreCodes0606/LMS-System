import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { ROLE_LABEL, useAuth } from '../lib/auth';
import { Alert, Button, Card, CardHeader, Field, Input, PageHeader } from '../components/ui';

export default function ProfilePage() {
  const { user, refresh } = useAuth();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.post('/auth/change-password', {
        current_password: data.get('current_password'),
        new_password: data.get('new_password'),
      });
      setMessage('Password changed.');
      form.reset();
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const details: Array<[string, string]> = [
    ['Full name', user.full_name],
    ['Institutional ID', user.institutional_id],
    ['Email', user.email],
    ['Role', ROLE_LABEL[user.role]],
    ['Department', user.department_name ?? '—'],
    ['Programme', user.programme_name ?? '—'],
    ['Batch', user.batch_name ?? '—'],
    ['Section', user.section_name ?? '—'],
    ['Semester', user.semester_number ? String(user.semester_number) : '—'],
  ];

  return (
    <div>
      <PageHeader title="Profile" description="Your account details and password." />
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader title="Account details" />
          <dl className="divide-y divide-slate-100">
            {details.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4 px-5 py-3">
                <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
                <dd className="text-sm font-medium text-slate-800">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <CardHeader title="Change password" subtitle="At least 8 characters. Sessions stay signed in." />
          <form onSubmit={changePassword} className="space-y-3 p-5">
            {error ? <Alert>{error}</Alert> : null}
            {message ? <Alert tone="green">{message}</Alert> : null}
            <Field label="Current password">
              <Input type="password" name="current_password" required autoComplete="current-password" />
            </Field>
            <Field label="New password">
              <Input type="password" name="new_password" minLength={8} required autoComplete="new-password" />
            </Field>
            <Button type="submit" loading={busy}>
              Update password
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
