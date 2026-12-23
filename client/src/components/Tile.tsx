import { ArrowUpRight, type LucideIcon } from 'lucide-react';
import { useId, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SOFT, TONE_HEX, type Tone } from '../lib/tones';
import { RevealItem } from './motion';
import { cn } from './ui';

export const glow = (tone: Tone) => ({ '--glow': TONE_HEX[tone] }) as CSSProperties;

export function IconChip({ icon: Icon, tone, className }: { icon: LucideIcon; tone: Tone; className?: string }) {
  return (
    <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset ring-ink/5', SOFT[tone], className)} aria-hidden>
      <Icon size={19} strokeWidth={1.75} />
    </span>
  );
}

/** One block of a home page. The link opens the full page behind it. */
export function Tile({
  title,
  icon: Icon,
  tone,
  to,
  className,
  children,
}: {
  title: string;
  icon: LucideIcon;
  tone: Tone;
  to?: string;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <RevealItem role="region" aria-labelledby={id} className={cn('sheet glow flex min-w-0 flex-col p-5', className)} style={glow(tone)}>
      <div className="mb-4 flex items-center gap-2.5">
        <Icon size={19} strokeWidth={1.75} color={TONE_HEX[tone]} aria-hidden />
        <h2 id={id} className="min-w-0 flex-1 font-semibold leading-tight">
          {title}
        </h2>
        {to ? (
          <Link to={to} aria-label={`Open ${title.toLowerCase()}`} className="-m-2 grid h-10 w-10 place-items-center rounded-lg text-muted transition hover:bg-ink/5 hover:text-ink">
            <ArrowUpRight size={18} strokeWidth={1.75} aria-hidden />
          </Link>
        ) : null}
      </div>
      {children}
    </RevealItem>
  );
}

/** A date as a small calendar leaf. */
export function DateChip({ date, tone }: { date: string; tone: Tone }) {
  const day = new Date(date);
  return (
    <span className={cn('grid h-12 w-12 shrink-0 place-content-center rounded-xl text-center leading-none ring-1 ring-inset ring-ink/5', SOFT[tone])}>
      <span className="text-lg font-semibold tabular-nums tracking-tight">{day.getDate()}</span>
      <span className="text-xs">{day.toLocaleDateString('en-IN', { month: 'short' })}</span>
    </span>
  );
}
