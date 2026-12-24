import { ClipboardCheck, GraduationCap, MessageCircleQuestion, NotebookPen, Presentation, ShieldCheck, Trophy, UsersRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Alert, Button, Field, Input } from '../components/ui';
import { IconChip } from '../components/Tile';
import { BCETLogo, INSTITUTION_NAME, INSTITUTION_LOCATION } from '../components/BCETLogo';

const DEMO = [
  { role: 'Student', email: 'student@smartlearn.edu', icon: GraduationCap, tone: 'blue' },
  { role: 'Teacher', email: 'teacher@smartlearn.edu', icon: Presentation, tone: 'orange' },
  { role: 'HOD', email: 'hod.cse@smartlearn.edu', icon: UsersRound, tone: 'green' },
  { role: 'Administrator', email: 'admin@smartlearn.edu', icon: ShieldCheck, tone: 'violet' },
] as const;

const FEATURES = [
  { icon: NotebookPen, title: 'Know what is due', text: 'Assignments, quizzes and classes in one list for today.' },
  { icon: ClipboardCheck, title: 'Stay above the line', text: 'See how many classes you need, subject by subject.' },
  { icon: MessageCircleQuestion, title: 'Ask your notes', text: 'The tutor answers from your subject material and shows where.' },
  { icon: Trophy, title: 'Follow your marks', text: 'Published results and feedback as soon as they are out.' },
] as const;

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [demo, setDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Only an installation with demo data has these accounts.
  useEffect(() => {
    api
      .get<{ demo: boolean }>('/health')
      .then((data) => {
        if (!data.demo) return;
        setDemo(true);
        setEmail((now) => now || DEMO[0].email);
        setPassword((now) => now || 'Passw0rd!');
      })
      .catch(() => undefined);
  }, []);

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
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="deep aurora flex flex-col justify-between gap-10 px-6 py-8 sm:px-10 lg:m-3 lg:rounded-3xl lg:px-14 lg:py-12">
        <div className="flex items-center gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white">
            <BCETLogo height={44} />
          </span>
          <div className="min-w-0">
            <p className="text-xl font-semibold leading-tight">SmartLearn</p>
            <p className="text-xs">
              {INSTITUTION_NAME}, {INSTITUTION_LOCATION}
            </p>
          </div>
        </div>
        <div className="max-lg:hidden">
          <h1 className="max-w-lg text-6xl font-semibold leading-[1.02] tracking-tight">Your whole semester, one clear page a day.</h1>
          <ul className="mt-10 grid max-w-2xl gap-3 xl:grid-cols-2">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="glass flex gap-4 p-4">
                <feature.icon size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[#a9bcff]" aria-hidden />
                <div>
                  <p className="font-semibold leading-tight">{feature.title}</p>
                  <p className="mt-0.5 text-xs text-on-deep">{feature.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs max-lg:hidden">Academic session 2026 to 2027</p>
      </div>

      <div className="flex items-center justify-center bg-sheet px-5 py-10">
        <div className="w-full max-w-md">
          <h2 className="text-3xl font-semibold">Sign in</h2>
          <p className="mt-1 text-muted">Use your institutional email address.</p>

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

          {demo ? (
          <div className="mt-8 rounded-2xl bg-desk p-4">
            <p className="font-semibold">Demo accounts</p>
            <p className="text-xs text-muted">Choose one to fill in the form. The password is Passw0rd!</p>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {DEMO.map((account) => (
                <li key={account.email}>
                  <button
                    type="button"
                    aria-pressed={email === account.email}
                    className="flex w-full items-center gap-3 rounded-xl border border-rule bg-sheet p-2.5 text-left hover:border-edge aria-pressed:border-action aria-pressed:bg-blue-soft"
                    onClick={() => {
                      setEmail(account.email);
                      setPassword('Passw0rd!');
                      setError(null);
                    }}
                  >
                    <IconChip icon={account.icon} tone={account.tone} />
                    <span className="min-w-0">
                      <span className="block font-medium leading-tight">{account.role}</span>
                      <span className="block truncate text-xs text-muted">{account.email.split('@')[0]}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
