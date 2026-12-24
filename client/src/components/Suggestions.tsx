import { Check, CircleAlert, Plus, type LucideIcon } from 'lucide-react';
import { Button, cn } from './ui';

export interface Point {
  kind: 'wrong' | 'missing' | 'right';
  work: string | null;
  note: string;
  title: string;
  comment: string;
}

export const POINT_KIND: Record<Point['kind'], { label: string; icon: LucideIcon; className: string; mark: string }> = {
  wrong: { label: 'Does not match the notes', icon: CircleAlert, className: 'text-orange-ink', mark: 'bg-orange-soft text-orange-ink' },
  missing: { label: 'Could be added', icon: Plus, className: 'text-blue-ink', mark: '' },
  right: { label: 'Done well', icon: Check, className: 'text-green-ink', mark: 'bg-green-soft text-green-ink' },
};

/** Suggested comments with the sentence of the notes behind each. The teacher takes over what they agree with. */
export function Suggestions({ points, used, shown, onShow, onUse }: { points: Point[]; used: number[]; shown: number | null; onShow: (index: number | null) => void; onUse: (index: number) => void }) {
  if (!points.length) return <div className="ai-draft p-4 text-sm">No comment passed the checks. The work may be about something your notes do not cover.</div>;
  return (
    <div>
      <p className="mb-2 text-xs text-muted">Suggested by AI and possibly wrong. Use what you agree with.</p>
      <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
        {points.map((point, index) => {
          const { label, icon: Icon, className } = POINT_KIND[point.kind];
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
                <Button type="button" size="sm" variant="ghost" aria-expanded={shown === index} onClick={() => onShow(shown === index ? null : index)}>
                  {shown === index ? 'Hide the note' : point.work ? 'Show where' : 'Show the note'}
                </Button>
                <Button type="button" size="sm" variant="secondary" disabled={added} onClick={() => onUse(index)}>
                  {added ? 'Added' : 'Use this'}
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
