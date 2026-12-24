import { Check, FileText, Pencil, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { confirmAction } from '../lib/confirm';
import { Alert, Badge, Button, Field, Input, Modal, Textarea, cn } from './ui';

export interface QuestionDraft {
  id: number;
  title: string;
  status: 'draft' | 'approved' | 'rejected';
  created_at: string;
  created_by_name: string;
  course_id: number;
  code: string;
  course_title: string;
  questions_json: string;
  provider: string;
  concept_name: string | null;
  resource_title: string | null;
}

export interface DraftItem {
  question: string;
  options: string[];
  answer: string;
  explanation?: string;
  quote?: string;
  title?: string;
  rejected?: boolean;
  edited?: boolean;
}

export const itemsOf = (draft: QuestionDraft): DraftItem[] => JSON.parse(draft.questions_json) as DraftItem[];

/** One line for lists: how many, and what became of them. */
export function draftSummary(draft: QuestionDraft): string {
  const items = itemsOf(draft);
  const kept = items.filter((item) => !item.rejected).length;
  const count = `${items.length} ${items.length === 1 ? 'question' : 'questions'}`;
  return draft.status === 'approved' && kept < items.length ? `${kept} of ${count} kept` : count;
}

type Decision = 'keep' | 'leave';

/** The teacher reads every question, corrects it when needed, and decides about each one. */
export function DraftReview({ draft, onClose, onSaved }: { draft: QuestionDraft; onClose: () => void; onSaved: (kept: number) => void }) {
  const [items, setItems] = useState(() => itemsOf(draft));
  const [decisions, setDecisions] = useState<Record<number, Decision>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = draft.status === 'draft';
  const decided = Object.keys(decisions).length;
  const kept = Object.values(decisions).filter((value) => value === 'keep').length;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/ai/quizzes/${draft.id}/decide`, {
        questions: items.map((item, index) => ({ keep: decisions[index] === 'keep', question: item.question, options: item.options, answer: item.answer, explanation: item.explanation ?? '' })),
      });
      onSaved(kept);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function close() {
    if (open && decided && !(await confirmAction({ title: 'Close without saving?', body: 'Your decisions and corrections in this draft are lost. The draft stays.', action: 'Close', danger: true }))) return;
    onClose();
  }

  return (
    <Modal open onClose={() => void close()} title={draft.concept_name ?? draft.title} width="max-w-3xl">
      <p className="mb-4 text-sm text-muted">
        {!open
          ? `${draft.code} ${draft.course_title}. Checked already.`
          : draft.provider === 'rules'
            ? 'These come from simple fill-in-the-blank rules, because the AI model was not running. Read each one carefully.'
            : draft.provider === 'earlier'
              ? 'Check that each question has one right answer and fits the syllabus. Students see only what you keep.'
              : 'Written by AI from your notes. It has checked that each question has one right answer, but it can still be wrong. Students see only what you keep.'}
      </p>
      {error ? <div className="mb-4"><Alert>{error}</Alert></div> : null}
      <ol className="space-y-4">
        {items.map((item, index) => {
          const decision = open ? decisions[index] : item.rejected ? 'leave' : draft.status === 'approved' ? 'keep' : 'leave';
          return (
            <li key={index} className={cn('rounded-2xl border p-4 transition sm:p-5', decision === 'keep' ? 'border-green-mark/50 bg-green-soft/40' : decision === 'leave' ? 'border-rule opacity-60' : 'ai-draft')}>
              {editing === index ? (
                <EditItem
                  item={item}
                  onCancel={() => setEditing(null)}
                  onSave={(next) => {
                    setItems((now) => now.map((row, at) => (at === index ? next : row)));
                    setDecisions((now) => ({ ...now, [index]: 'keep' }));
                    setEditing(null);
                  }}
                />
              ) : (
                <>
                  <p className="flex items-start gap-3 font-medium leading-snug">
                    <span className="tabular-nums text-muted">{index + 1}</span>
                    <span className="flex-1">{item.question}</span>
                    {item.edited ? <Badge>Corrected</Badge> : null}
                  </p>
                  <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                    {item.options.map((option) => (
                      <li key={option} className={cn('flex items-start gap-2 rounded-lg px-3 py-2 text-sm', option === item.answer ? 'bg-green-soft font-medium text-green-ink' : 'bg-ink/4')}>
                        {option === item.answer ? <Check size={16} strokeWidth={2.5} className="mt-0.5 shrink-0" aria-label="Right answer" /> : null}
                        {option}
                      </li>
                    ))}
                  </ul>
                  {item.explanation ? (
                    <p className="mt-3 flex items-start gap-2 text-sm text-muted">
                      <FileText size={15} className="mt-0.5 shrink-0" aria-hidden />
                      <span>
                        {item.explanation}
                        {item.quote && item.title ? <span className="block text-xs">From {item.title}. Students see this sentence after they answer.</span> : null}
                      </span>
                    </p>
                  ) : null}
                  {open ? (
                    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={`Decision about question ${index + 1}`}>
                      <Button size="sm" variant={decision === 'keep' ? 'primary' : 'secondary'} aria-pressed={decision === 'keep'} onClick={() => setDecisions((now) => ({ ...now, [index]: 'keep' }))}>
                        <Check size={15} aria-hidden />
                        Keep
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditing(index)}>
                        <Pencil size={15} aria-hidden />
                        Correct it
                      </Button>
                      <Button size="sm" variant="ghost" aria-pressed={decision === 'leave'} onClick={() => setDecisions((now) => ({ ...now, [index]: 'leave' }))}>
                        <X size={15} aria-hidden />
                        Leave out
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </li>
          );
        })}
      </ol>
      {open ? (
        <div className="sticky -bottom-4 -mx-1 -mb-4 mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-rule bg-raised px-1 pb-5 pt-4">
          <p className="text-sm text-muted" role="status">
            {decided < items.length ? `${items.length - decided} left to decide` : kept ? 'Kept questions go to practice and class questions.' : 'All of them are left out.'}
          </p>
          <Button onClick={() => void save()} loading={busy} disabled={decided < items.length || editing !== null}>
            {kept ? `Give ${kept} to students` : 'Save'}
          </Button>
        </div>
      ) : null}
    </Modal>
  );
}

function EditItem({ item, onSave, onCancel }: { item: DraftItem; onSave: (item: DraftItem) => void; onCancel: () => void }) {
  const [question, setQuestion] = useState(item.question);
  const [options, setOptions] = useState(item.options);
  const [right, setRight] = useState(item.options.indexOf(item.answer));
  const [explanation, setExplanation] = useState(item.explanation ?? '');
  const clean = options.map((option) => option.trim());
  const problem = question.trim().length < 5 ? 'Write the question.' : clean.some((option) => !option) ? 'Fill in every option.' : new Set(clean.map((option) => option.toLowerCase())).size < clean.length ? 'Two options are the same.' : null;
  return (
    <div className="space-y-3">
      <Field label="Question">
        <Textarea rows={2} value={question} maxLength={500} onChange={(event) => setQuestion(event.target.value)} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-sm">Options. Mark the right one.</legend>
        {options.map((option, index) => (
          <div key={index} className="flex items-center gap-3">
            <input type="radio" name="right-option" className="h-5 w-5" checked={right === index} onChange={() => setRight(index)} aria-label={`Option ${index + 1} is right`} />
            <Input value={option} maxLength={200} aria-label={`Option ${index + 1}`} onChange={(event) => setOptions((now) => now.map((row, at) => (at === index ? event.target.value : row)))} />
          </div>
        ))}
      </fieldset>
      <Field label="Shown after the answer">
        <Textarea rows={2} value={explanation} maxLength={600} onChange={(event) => setExplanation(event.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {problem ? <p className="mr-auto text-sm text-danger">{problem}</p> : null}
        <Button size="sm" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" disabled={Boolean(problem)} onClick={() => onSave({ ...item, question: question.trim(), options: clean, answer: clean[right], explanation: explanation.trim(), edited: true })}>
          Keep with this correction
        </Button>
      </div>
    </div>
  );
}
