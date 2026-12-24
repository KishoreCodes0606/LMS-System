import { MessageSquareWarning } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Alert, Button, Field, Modal, Textarea, cn } from './ui';

/** The student says that one record is wrong. It opens from the record itself. */
export function AskCorrection({ kind, of, record, value, compact }: { kind: 'attendance' | 'exam' | 'assignment' | 'quiz'; of: number; record: string; value: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = new FormData(event.currentTarget).get('message');
    setBusy(true);
    setError(null);
    try {
      await api.post('/corrections', { kind, of, message });
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Ask for a correction: ${record}`}
        title="Ask for a correction"
        className={cn('no-print inline-flex items-center justify-center gap-1.5 rounded-lg text-xs text-muted transition-colors hover:bg-slate-100 hover:text-ink', compact ? 'h-11 w-11 shrink-0' : 'min-h-11 px-2')}
      >
        <MessageSquareWarning size={16} strokeWidth={1.75} aria-hidden />
        {compact ? null : 'Something wrong?'}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Ask for a correction">
        {sent ? (
          <div className="space-y-4">
            <Alert tone="green">Your teacher has your request. You get a notice when it is answered.</Alert>
            <Link to="/corrections" className="btn btn-plain inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-medium">
              See your requests
            </Link>
          </div>
        ) : (
          <form onSubmit={send} className="space-y-4">
            <p className="text-sm text-muted">
              {record}. The record says <strong className="font-semibold text-ink first-letter:uppercase">{value}</strong>.
            </p>
            {error ? <Alert>{error}</Alert> : null}
            <Field label="What is wrong?" hint="Your teacher reads this and decides">
              <Textarea name="message" rows={4} minLength={10} maxLength={1000} required placeholder="I was in class and answered the second question." />
            </Field>
            <Button type="submit" loading={busy}>
              Send to your teacher
            </Button>
          </form>
        )}
      </Modal>
    </>
  );
}
