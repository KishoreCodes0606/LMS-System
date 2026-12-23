import { MARK_LETTER, MARK_STYLE, type Mark } from '../lib/attendance';
import { formatDate } from '../lib/format';
import { cn } from './ui';

/** Attendance as a register shows it: one cell per class, oldest first. */
export function RegisterStrip({ marks }: { marks: Array<{ date: string; status: string }> }) {
  return (
    <ol className="flex flex-wrap gap-1" aria-label="Classes, oldest first">
      {marks.map((mark, index) => {
        const status = mark.status as Mark;
        const label = `${formatDate(mark.date)}: ${status}`;
        return (
          <li
            key={index}
            title={label}
            className={cn('grid h-7 w-7 place-items-center rounded-md text-xs font-semibold', MARK_STYLE[status])}
          >
            <span aria-hidden>{MARK_LETTER[status]}</span>
            <span className="sr-only">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
