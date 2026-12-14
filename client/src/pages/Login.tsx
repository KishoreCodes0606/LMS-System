import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { Alert, Button, Field, Input } from '../components/ui';
import { BCETLogo, INSTITUTION_NAME, INSTITUTION_LOCATION } from '../components/BCETLogo';

const DEMO = [
  { role: 'Student', email: 'student@smartlearn.edu', note: 'Courses, attendance, assignments, AI tutor' },
  { role: 'Teacher', email: 'teacher@smartlearn.edu', note: 'Classes, materials, marking, quiz drafts' },
  { role: 'HOD', email: 'hod.cse@smartlearn.edu', note: 'Department oversight and reports' },
  { role: 'Administrator', email: 'admin@smartlearn.edu', note: 'Users, roles and academic setup' },
];

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('student@smartlearn.edu');
  const [password, setPassword] = useState('Passw0rd!');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const nextEmail = email.trim().toLowerCase();
    if (!nextEmail || !password) {
      setError('Please enter your institutional email and password.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await login(nextEmail, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[1.05fr_1fr]">
      <div className="relative overflow-hidden bg-slate-950 px-8 py-12 text-white lg:px-14 lg:py-16">
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-600/30 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="relative flex h-full flex-col justify-between gap-10">
          <div>
            <div className="flex items-center gap-3">
              <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-white p-1.5">
                <BCETLogo height={44} />
              </span>
              <div className="min-w-0">
                <p className="text-base font-semibold leading-tight">SmartLearn</p>
                <p className="mt-0.5 text-xs leading-snug text-slate-300">{INSTITUTION_NAME}</p>
                <p className="text-[11px] text-slate-400">{INSTITUTION_LOCATION}</p>
              </div>
            </div>
            <h1 className="mt-12 max-w-md text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              One campus platform. Four role-based workspaces. Grounded AI help.
            </h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-300">
              Courses, materials, attendance, assignments, notices, exams and reports live in one place. The tutor answers
              from approved course notes and cites its sources. Teachers review every AI draft.
            </p>
            <ul className="mt-8 grid max-w-md gap-3 text-sm text-slate-300">
              {[
                'Server-side role checks on every record',
                'Retrieval-augmented answers with source passages',
                'Audit trail for sensitive academic changes',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="mt-0.5 text-emerald-400">✓</span>
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-slate-500">
            SmartLearn LMS · AI-grounded learning, teaching and academic operations · Academic session 2026–27
          </p>
        </div>
      </div>

      <div className="flex items-center justify-center bg-[#f5f7fb] px-5 py-10">
        <div className="w-full max-w-md">
          <h2 className="text-xl font-semibold text-slate-900">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">Use your institutional email address.</p>

          <form onSubmit={submit} className="mt-6 space-y-4">
            {error ? <Alert>{error}</Alert> : null}
            <Field label="Institutional email" htmlFor="email">
              <Input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </Field>
            <Field label="Password" htmlFor="password">
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </Field>
            <Button type="submit" loading={loading} className="w-full">
              Sign in
            </Button>
          </form>

          <div className="mt-8 rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Demo accounts</p>
            <p className="mt-1 text-xs text-slate-500">Password for every demo account: Passw0rd!</p>
            <ul className="mt-3 divide-y divide-slate-100">
              {DEMO.map((account) => (
                <li key={account.email} className="py-2">
                  <button
                    type="button"
                    className="group w-full text-left"
                    onClick={() => {
                      setEmail(account.email);
                      setPassword('Passw0rd!');
                      setError(null);
                    }}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-800">{account.role}</span>
                      <span className="text-xs text-brand-600 opacity-0 transition group-hover:opacity-100">Use this</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500">{account.email}</span>
                    <span className="mt-0.5 block text-[11px] text-slate-400">{account.note}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
