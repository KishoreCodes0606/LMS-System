import { Check, CircleAlert, Download, Plus, Sparkles, type LucideIcon } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Button, Field, Input, LoadingBlock, Modal, Textarea, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';

export interface MarkTarget {
  id: number;
  full_name: string;
  file_name: string | null;
  note: string | null;
  marks: number | null;
  feedback: string | null;
}

interface Work {
  text: string;
  /** Why the file could not be read, when it could not. */
  unreadable: string | null;
  words: number;
  asked: { from: number; to: number } | null;
  suggestions_available: boolean;
}

interface Point {
  kind: 'wrong' | 'missing' | 'right';
  work: string | null;
  note: string;
  title: string;
  comment: string;
}

const KIND: Record<Point['kind'], { label: string; icon: LucideIcon; className: string; mark: string }> = {
  wrong: { label: 'Does not match the notes', icon: CircleAlert, className: 'text-orange-ink', mark: 'bg-orange-soft text-orange-ink' },
  missing: { label: 'Could be added', icon: Plus, className: 'text-blue-ink', mark: '' },
  right: { label: 'Done well', icon: Check, className: 'text-green-ink', mark: 'bg-green-soft text-green-ink' },
};

/** The student's text with the sentence of a comment marked. Line breaks may fall inside a sentence. */
function WithMark({ text, sentence, className }: { text: string; sentence: string | null; className: string }): ReactNode {
  if (!sentence) return text;
  const pattern = sentence.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const found = new RegExp(pattern).exec(text);
  if (!found) return text;
  return (
    <>
      {text.slice(0, found.index)}
      <mark ref={(element) => element?.scrollIntoView({ block: 'nearest' })} className={cn('rounded px-0.5', className)}>
        {found[0]}
      </mark>
      {text.slice(found.index + found[0].length)}
    </>
  );
}

/** Read the work, write the feedback, give the mark. The AI may suggest comments, never the mark. */
export function MarkWork({ submission, maxMarks, onClose, onSaved }: { submission: MarkTarget; maxMarks: number; onClose: () => void; onSaved: () => void }) {
  const work = useAsync(() => api.get<Work>(`/assignments/submissions/${submission.id}/work`), [submission.id]);
  const [feedback, setFeedback] = useState(submission.feedback ?? '');
  const [points, setPoints] = useState<Point[] | null>(null);
  const [used, setUsed] = useState<number[]>([]);
  const [shown, setShown] = useState<number | null>(null);
  const [thinking, setThinking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function suggest() {
    setThinking(true);
    setError(null);
    try {
      setPoints((await api.post<{ points: Point[] }>(`/assignments/submissions/${submission.id}/suggestions`)).points);
      setUsed([]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setThinking(false);
    }
  }

  function add(index: number) {
    setFeedback((now) => `${now.trimEnd()}${now.trim() ? '\n' : ''}${points![index].comment}`);
    setUsed((now) => [...now, index]);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.post(`/assignments/submissions/${submission.id}/grade`, { marks: Number(form.get('marks')), feedback, ai_helped: used.length > 0 && feedback.trim() !== '' });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const data = work.data;
  const chosen = shown === null ? null : (points?.[shown] ?? null);
  const outside = data?.asked && (data.words < data.asked.from || data.words > data.asked.to);

  return (
    <Modal open onClose={onClose} title={`Mark ${submission.full_name}`} width="max-w-5xl">
      <form onSubmit={save} className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
        <section aria-label="Student's work" className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted">
              {data ? `${data.words} ${data.words === 1 ? 'word' : 'words'}` : ''}
              {data?.asked ? <span className={cn(outside && 'font-medium text-orange-ink')}>{`. The task asks for ${data.asked.from} to ${data.asked.to}`}</span> : null}
            </p>
            {submission.file_name ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => void api.download(`/assignments/submissions/${submission.id}/file`, submission.file_name ?? 'submission')}>
                <Download size={15} aria-hidden />
                Original file
              </Button>
            ) : null}
          </div>
          {work.loading ? <LoadingBlock label="Opening the work" /> : null}
          {work.error ? <Alert>{work.error}</Alert> : null}
          {data?.unreadable ? <div className="mb-3"><Alert tone="amber">{data.unreadable}</Alert></div> : null}
          {data?.text ? (
            <div tabIndex={0} className="well max-h-[26rem] overflow-y-auto whitespace-pre-wrap rounded-xl p-4 font-serif text-[0.95rem] leading-[1.75]">
              <WithMark text={data.text} sentence={chosen?.work ?? null} className={chosen ? KIND[chosen.kind].mark : ''} />
            </div>
          ) : null}
        </section>

        <div className="min-w-0 space-y-4">
          {error ? <Alert>{error}</Alert> : null}
          {points === null ? (
            <div className="ai-draft p-4">
              <p className="text-sm">{data?.suggestions_available === false ? 'The AI model is not running, so there are no suggestions now. You can write the feedback as usual.' : 'Compare the work with your course notes and suggest comments. It stays on this computer. The mark is always yours.'}</p>
              <Button type="button" variant="secondary" className="mt-3" loading={thinking} disabled={!data?.text || !data.suggestions_available} onClick={() => void suggest()}>
                <Sparkles size={16} className="text-violet-mark" aria-hidden />
                {thinking ? 'Reading and checking' : 'Suggest comments'}
              </Button>
            </div>
          ) : points.length === 0 ? (
            <div className="ai-draft p-4 text-sm">No comment passed the checks. The work may be about something your notes do not cover.</div>
          ) : (
            <div>
              <p className="mb-2 text-xs text-muted">Suggested by AI and possibly wrong. Read the marked sentence, then use what you agree with.</p>
              <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
                {points.map((point, index) => {
                  const { label, icon: Icon, className } = KIND[point.kind];
                  const added = used.includes(index);
                  return (
                    <li key={index} className={cn('rounded-xl border p-3 transition', shown === index ? 'border-action' : 'border-rule', added && 'opacity-60')}>
                      <p className={cn('flex items-center gap-1.5 text-xs font-medium', className)}>
                        <Icon size={14} strokeWidth={2.5} aria-hidden />
                        {label}
                      </p>
                      <p className="mt-1 text-sm leading-snug">{point.comment}</p>
                      {shown === index ? <p className="mt-2 border-l-2 border-violet-mark/50 pl-3 font-serif text-sm text-muted">{point.note}</p> : null}
                      <span className="mt-2 flex gap-2">
                        <Button type="button" size="sm" variant="ghost" aria-expanded={shown === index} onClick={() => setShown(shown === index ? null : index)}>
                          {shown === index ? 'Hide the note' : point.work ? 'Show where' : 'Show the note'}
                        </Button>
                        <Button type="button" size="sm" variant="secondary" disabled={added} onClick={() => add(index)}>
                          {added ? 'Added' : 'Use this'}
                        </Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <Field label="Feedback" hint={used.length ? 'Read it once more. The student sees that AI helped and that you checked it.' : undefined}>
            <Textarea rows={7} value={feedback} maxLength={3000} onChange={(event) => setFeedback(event.target.value)} placeholder="What was strong, what to improve" />
          </Field>
          <Field label={`Marks (out of ${maxMarks})`}>
            <Input name="marks" type="number" min={0} max={maxMarks} step="0.5" defaultValue={submission.marks ?? ''} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save mark
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
