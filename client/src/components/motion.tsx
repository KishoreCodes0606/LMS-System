import { animate, motion, useInView, useReducedMotion, type HTMLMotionProps } from 'motion/react';
import { useEffect, useRef, type ReactNode, type PointerEvent } from 'react';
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
    <div role="group" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl track p-1 [scrollbar-width:none]">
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
            {on ? <motion.span layoutId={id} transition={SPRING} className="absolute inset-0 rounded-lg bg-raised shadow-lift" /> : null}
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

/**
 * A panel that leans a little towards the mouse, with light sliding along its top edge.
 * Styles are written straight to the elements, so React does not render on each move.
 */
export function Tilt({ children, className, max = 1.5 }: { children: ReactNode; className?: string; max?: number }) {
  const panel = useRef<HTMLDivElement>(null);
  const sheen = useRef<HTMLSpanElement>(null);
  const box = useRef<DOMRect | null>(null);
  const frame = useRef(0);
  const still = useReducedMotion();
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function flat() {
    cancelAnimationFrame(frame.current);
    box.current = null;
    if (panel.current) {
      panel.current.style.transition = 'transform .4s cubic-bezier(.2,.8,.2,1)';
      panel.current.style.transform = '';
    }
    if (sheen.current) sheen.current.style.opacity = '0';
  }

  function lean(event: PointerEvent<HTMLDivElement>) {
    if (still || event.pointerType !== 'mouse' || event.buttons || !panel.current) return;
    const area = (box.current ??= panel.current.getBoundingClientRect());
    const x = Math.min(1, Math.max(0, (event.clientX - area.left) / area.width));
    const y = Math.min(1, Math.max(0, (event.clientY - area.top) / area.height));
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (!panel.current || !sheen.current) return;
      panel.current.style.transition = 'transform .08s linear';
      panel.current.style.transform = `perspective(1000px) rotateX(${((0.5 - y) * 2 * max).toFixed(2)}deg) rotateY(${((x - 0.5) * 2 * max).toFixed(2)}deg)`;
      sheen.current.style.transform = `translate(${((x - 0.5) * 50).toFixed(1)}%, -30%)`;
      sheen.current.style.opacity = (1 - y).toFixed(2);
    });
  }

  return (
    <div ref={panel} className={className} onPointerMove={lean} onPointerLeave={flat} onPointerDown={flat}>
      <span ref={sheen} className="sheen" aria-hidden />
      {children}
    </div>
  );
}
