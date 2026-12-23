import { Check } from 'lucide-react';
import { motion } from 'motion/react';
import { SPRING } from './motion';
import { cn } from './ui';

export interface Poll {
  id: number;
  course_id: number;
  section_id: number;
  code: string;
  course_title: string;
  section_name: string;
  prompt: string;
  options: Array<{ key: string; text: string }>;
  status: 'open' | 'closed';
  final: boolean;
  has_answer: boolean;
  correct_key?: string | null;
  hide_bars: boolean;
  opened_at: string;
  my_answer?: string | null;
  answered?: number;
  counts?: Record<string, number>;
}

/**
 * Columns that rise out of a groove. Each one is full height and only moves up or down, which
 * costs no layout. Every column is blue until the answer is shown, so colour gives nothing away.
 */
export function PollBars({ poll, counts, large }: { poll: Poll; counts: Record<string, number> | null; large?: boolean }) {
  const total = counts ? Object.values(counts).reduce((sum, n) => sum + n, 0) : 0;
  const shown = poll.final && poll.has_answer;
  return (
    <ol className="grid gap-3 sm:gap-5" style={{ gridTemplateColumns: `repeat(${poll.options.length}, minmax(0, 1fr))` }}>
      {poll.options.map((option, index) => {
        const count = counts?.[option.key] ?? 0;
        const percent = total ? Math.round((count / total) * 100) : 0;
        const right = shown && option.key === poll.correct_key;
        return (
          <li key={option.key} className="flex min-w-0 flex-col">
            <p className={cn('text-center font-semibold tabular-nums', large ? 'text-4xl' : 'text-2xl')}>
              {counts ? count : '–'}
              <span className={cn('block font-normal text-muted', large ? 'text-xl' : 'text-xs')}>{counts ? `${percent}%` : 'hidden'}</span>
            </p>
            <span className={cn('track relative mt-2 block overflow-hidden rounded-2xl', large ? 'h-[34vh] min-h-40' : 'h-44')} aria-hidden>
              <motion.span
                initial={{ y: '100%' }}
                animate={{ y: `${100 - percent}%` }}
                transition={SPRING}
                className={cn(
                  'absolute inset-0 rounded-2xl shadow-[inset_0_2px_0_rgb(255_255_255/0.4),inset_0_-10px_20px_-10px_rgb(0_0_0/0.3)] transition-colors duration-500',
                  right ? 'bg-green-solid' : shown ? 'bg-slate-400 opacity-60' : 'bg-blue-solid',
                )}
              />
            </span>
            <p className={cn('mt-3 break-words text-center leading-snug', large ? 'text-2xl' : 'text-sm', right && 'font-semibold text-green-ink')}>
              {right ? <Check size={large ? 26 : 17} strokeWidth={3} className="mr-2 inline" aria-label="Right answer" /> : <span className="mr-2 font-semibold text-muted">{String.fromCharCode(65 + index)}</span>}
              {option.text}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
