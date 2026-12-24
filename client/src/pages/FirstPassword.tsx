import { KeyRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Field, Input } from '../components/ui';
import { api, setToken } from '../lib/api';
import { useAuth } from '../lib/auth';

/** After signing in with a password that somebody else chose. Nothing else opens before this. */
export default function FirstPasswordPage() {
  const { user, refresh, logout } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get('new_password') !== form.get('again')) return setError('The two new passwords are not the same.');
    setBusy(true);
    setError(null);
    try {
      const changed = await api.post<{ token: string }>('/auth/change-password', { current_password: form.get('current_password'), new_password: form.get('new_password') });
      setToken(changed.token);
      await refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <form onSubmit={submit} className="sheet w-full max-w-md space-y-5 p-7 sm:p-9">
        <span className="grid h-12 w-12 place-items-center rounded-xl bg-blue-soft text-blue-ink" aria-hidden>
          <KeyRound size={22} strokeWidth={1.75} />
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Choose your own password</h1>
          <p className="mt-1 text-sm text-muted">Hello {user?.full_name}. Somebody else set your present password, so replace it now. Only you should know the new one.</p>
        </div>
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Password you were given">
          <Input name="current_password" type="password" autoComplete="current-password" required />
        </Field>
        <Field label="New password" hint="At least 8 characters">
          <Input name="new_password" type="password" autoComplete="new-password" minLength={8} required />
        </Field>
        <Field label="New password again">
          <Input name="again" type="password" autoComplete="new-password" minLength={8} required />
        </Field>
        <Button type="submit" loading={busy} className="w-full">
          Save and continue
        </Button>
        <button type="button" onClick={logout} className="w-full text-center text-sm text-muted underline-offset-4 hover:underline">
          Sign out
        </button>
      </form>
    </main>
  );
}
