import { motion } from 'motion/react';
import { useId, useState, type ReactNode } from 'react';
import { FILL, MARK, type Tone } from '../lib/tones';
import { CountUp, EASE } from './motion';
import { cn } from './ui';

/** Lighter partner of each colour, for gradients inside one mark. */
const LIGHT: Record<Tone, string> = {
  blue: '#6f93ff',
  orange: '#ff9a5c',
  green: '#35c98f',
  violet: '#a98bff',
  pink: '#ff7fae',
  amber: '#ffcf5c',
  sky: '#45c3e6',
};

export interface TrendPoint {
  label: string;
  value: number;
}

/** A percentage over time, with the required level and a value on hover or focus. */
export function AreaTrend({ points, target, tone, height = 150, name }: { points: TrendPoint[]; target?: number; tone: Tone; height?: number; name: string }) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const width = 600;
  const pad = { top: 14, bottom: 8 };
  const low = Math.max(0, Math.min(...points.map((p) => p.value), target ?? 100) - 12);
  const x = (index: number) => (points.length === 1 ? width / 2 : (index / (points.length - 1)) * width);
  const y = (value: number) => pad.top + (1 - (value - low) / (100 - low)) * (height - pad.top - pad.bottom);
  // Smooth between points without overshooting them.
  const line = points
    .map((point, index) => {
      if (!index) return `M ${x(0)} ${y(point.value)}`;
      const middle = (x(index - 1) + x(index)) / 2;
      return `C ${middle} ${y(points[index - 1].value)}, ${middle} ${y(point.value)}, ${x(index)} ${y(point.value)}`;
    })
    .join(' ');
  const shown = active ?? points.length - 1;
  const current = points[shown];

  return (
    <figure className="m-0" aria-label={`${name}. ${points.map((p) => `${p.label}: ${p.value}%`).join(', ')}`}>
      <div className="relative" style={{ height }} onMouseLeave={() => setActive(null)}>
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={MARK[tone]} stopOpacity="0.28" />
              <stop offset="1" stopColor={MARK[tone]} stopOpacity="0" />
            </linearGradient>
          </defs>
          {target === undefined ? null : (
            <line x1="0" x2={width} y1={y(target)} y2={y(target)} stroke="var(--edge)" strokeWidth="1" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />
          )}
          <motion.path d={`${line} L ${x(points.length - 1)} ${height} L ${x(0)} ${height} Z`} fill={`url(#${id})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5, duration: 0.6 }} />
          <motion.path
            d={line}
            fill="none"
            stroke={MARK[tone]}
            strokeWidth="2.5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            initial={{ clipPath: 'inset(-20% 100% -20% 0)' }}
            animate={{ clipPath: 'inset(-20% -2% -20% 0)' }}
            transition={{ duration: 1.1, ease: EASE }}
          />
        </svg>
        <span
          className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sheet transition-[left,top] duration-200"
          style={{ left: `${(x(shown) / width) * 100}%`, top: y(current.value), background: MARK[tone], boxShadow: `0 0 0 4px color-mix(in srgb, ${MARK[tone]} 20%, transparent)` }}
          aria-hidden
        />
        <div className="absolute inset-0 flex">
          {points.map((_, index) => (
            <span key={index} className="flex-1" onMouseEnter={() => setActive(index)} />
          ))}
        </div>
      </div>
      <figcaption className="mt-2 flex justify-between text-xs text-muted">
        <span>{points[0].label}</span>
        <span className="font-medium tabular-nums text-ink">
          {current.label}: {current.value}%
        </span>
      </figcaption>
    </figure>
  );
}

/** A value against a required level, as an arc that sweeps into place. */
export function Gauge({ percent, target, tone = 'green', size = 148, live, mark, children }: { percent: number; target?: number; /** Where the value stands today, kept as a notch. */ mark?: number; tone?: Tone; size?: number; /** Follow a slider at once instead of sweeping. */ live?: boolean; children?: ReactNode }) {
  const id = useId();
  const low = target !== undefined && percent < target;
  const shade = low ? 'orange' : tone;
  const radius = 52;
  const sweep = 0.75;
  const length = 2 * Math.PI * radius;
  const marker = 135 + (target ?? 0) * 3.6 * sweep;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${percent}%${target === undefined ? '' : `, ${target}% required`}`}>
      <svg viewBox="0 0 120 120" className="h-full w-full overflow-visible">
        <defs>
          {/* The ring is turned by 135 degrees, so these points are the top and bottom on screen. */}
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="23" y1="97" x2="97" y2="23">
            <stop offset="0" stopColor={LIGHT[shade]} />
            <stop offset="1" stopColor={FILL[shade]} />
          </linearGradient>
          <linearGradient id={`${id}-groove`} gradientUnits="userSpaceOnUse" x1="23" y1="97" x2="97" y2="23">
            <stop offset="0" stopColor="#000" stopOpacity="0.2" />
            <stop offset="0.6" stopColor="#000" stopOpacity="0.03" />
          </linearGradient>
        </defs>
        <g transform="rotate(135 60 60)" fill="none" strokeWidth="9" strokeLinecap="round">
          <circle cx="60" cy="60" r={radius} strokeWidth="13" stroke="var(--track)" strokeDasharray={`${length * sweep} ${length}`} />
          <circle cx="60" cy="60" r={radius} strokeWidth="13" stroke={`url(#${id}-groove)`} strokeDasharray={`${length * sweep} ${length}`} />
          <motion.circle
            cx="60"
            cy="60"
            r={radius}
            stroke={`url(#${id})`}
            initial={live ? false : { strokeDasharray: `0 ${length}` }}
            animate={{ strokeDasharray: `${(Math.min(percent, 100) / 100) * length * sweep} ${length}` }}
            transition={live ? { duration: 0 } : { duration: 1.1, ease: EASE }}
          />
        </g>
        {mark === undefined ? null : <circle cx={60 + radius} cy="60" r="3.2" fill="var(--sheet)" stroke="var(--muted)" strokeWidth="1.8" transform={`rotate(${135 + Math.min(mark, 100) * 3.6 * sweep} 60 60)`} />}
        {target === undefined ? null : <line x1={60 + radius - 8} x2={60 + radius + 8} y1="60" y2="60" stroke="var(--ink)" strokeWidth="2" strokeLinecap="round" transform={`rotate(${marker} 60 60)`} />}
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <span className="text-3xl font-semibold tabular-nums tracking-tight">
          {live ? `${percent}%` : <CountUp value={percent} suffix="%" />}
        </span>
        {children ? <span className="text-xs text-muted">{children}</span> : null}
      </div>
    </div>
  );
}

/** A thin bar against a required level. The value is written beside it by the caller. */
export function Meter({ percent, target, tone, className }: { percent: number; target?: number; tone: Tone; className?: string }) {
  return (
    <div className={cn('track relative h-2 rounded-full', className)} aria-hidden>
      <motion.div
        className="h-full origin-left rounded-full"
        style={{ width: `${Math.min(100, percent)}%`, background: `linear-gradient(180deg, ${LIGHT[tone]}, ${FILL[tone]})` }}
        initial={{ scaleX: 0 }}
        whileInView={{ scaleX: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.9, ease: EASE }}
      />
      {target === undefined ? null : <span className="absolute -inset-y-1 w-0.5 rounded bg-ink/70" style={{ left: `${target}%` }} />}
    </div>
  );
}
