import { animate, motion, useInView, useReducedMotion, type HTMLMotionProps } from 'motion/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from './ui';

export const SPRING = { type: 'spring', stiffness: 420, damping: 36 } as const;
export const EASE = [0.2, 0.8, 0.2, 1] as const;

/** Children marked with RevealItem arrive one after another, once per visit. */
export function Reveal({ children, className, ...props }: HTMLMotionProps<'div'>) {
  return (
    <motion.div className={className} initial="hidden" animate="shown" variants={{ shown: { transition: { staggerChildren: 0.055 } } }} {...props}>
      {children}
    </motion.div>
  );
}

export function RevealItem({ children, className, ...props }: HTMLMotionProps<'div'>) {
  const still = useReducedMotion();
  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: still ? 0 : 14 },
        shown: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
      }}
      {...props}
    >
      {children}
    </motion.div>
  );
}

/** Counts to a value when it first shows, and from the old value when it changes. */
export function CountUp({ value, decimals = 0, suffix = '' }: { value: number; decimals?: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  const visible = useInView(ref, { once: true });
  const still = useReducedMotion();
  const text = (n: number) => `${n.toFixed(decimals)}${suffix}`;

  useEffect(() => {
    if (!visible) return;
    if (still) {
      if (ref.current) ref.current.textContent = text(value);
      return;
    }
    const controls = animate(from.current, value, {
      duration: 0.8,
      ease: EASE,
      onUpdate: (n) => {
        from.current = n;
        if (ref.current) ref.current.textContent = text(n);
      },
    });
    // A slowed-down browser may stall the animation; the true number must still appear.
    const settle = window.setTimeout(() => {
      controls.stop();
      from.current = value;
      if (ref.current) ref.current.textContent = text(value);
    }, 1100);
    return () => {
      window.clearTimeout(settle);
      controls.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, visible, still]);

  return (
    <>
      <span ref={ref} aria-hidden>
        {text(0)}
      </span>
      <span className="sr-only">{text(value)}</span>
    </>
  );
}

/** A row of choices with a highlight that glides to the chosen one. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  id,
}: {
  options: Array<{ id: T; label: string; icon?: ReactNode; count?: number }>;
  value: T;
  onChange: (id: T) => void;
  label: string;
  id: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1 [scrollbar-width:none]">
      {options.map((option) => {
        const on = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.id)}
            className={cn('relative min-h-9 whitespace-nowrap rounded-lg px-3.5 text-sm font-medium transition-colors', on ? 'text-ink' : 'text-muted hover:text-ink')}
          >
            {on ? <motion.span layoutId={id} transition={SPRING} className="absolute inset-0 rounded-lg bg-sheet shadow-[0_1px_2px_rgb(19_27_51/0.12),0_4px_10px_-4px_rgb(19_27_51/0.25)]" /> : null}
            <span className="relative flex items-center gap-2">
              {option.icon}
              {option.label}
              {option.count === undefined ? null : <span className="tabular-nums text-muted">{option.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
