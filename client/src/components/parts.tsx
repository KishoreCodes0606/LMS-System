import { ArrowLeft, Check, FileUp, Search, type LucideIcon } from 'lucide-react';
import { useRef, useState, type InputHTMLAttributes, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { Input, cn } from './ui';

export function IconButton({ label, icon: Icon, danger, className, ...props }: { label: string; icon: LucideIcon; danger?: boolean; className?: string; disabled?: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-ink/5 active:scale-95 disabled:opacity-40', danger ? 'hover:text-danger' : 'hover:text-ink', className)}
      {...props}
    >
      <Icon size={17} strokeWidth={1.75} aria-hidden />
    </button>
  );
}

export function SearchField({ className, ...props }: InputHTMLAttributes<HTMLInputElement> & { 'aria-label': string }) {
  return (
    <div className={cn('relative', className)}>
      <Search size={17} strokeWidth={1.75} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
      <Input type="search" {...props} className="pl-10" />
    </div>
  );
}

export function BackLink({ to, children }: { to: string; children: string }) {
  return (
    <Link to={to} className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-sm text-muted transition hover:text-ink">
      <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
      {children}
    </Link>
  );
}

/** A file input that also accepts a dropped file and names what was chosen. */
export function DropZone({ name, accept, hint, inputRef }: { name: string; accept: string; hint: string; inputRef?: RefObject<HTMLInputElement> }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  return (
    <label
      className={cn('relative flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-5 text-center transition focus-within:border-action', over ? 'border-action bg-blue-soft' : 'border-edge/70 bg-slate-50 hover:border-action')}
      onDragEnter={() => setOver(true)}
      onDragLeave={() => setOver(false)}
      onDrop={() => setOver(false)}
    >
      <FileUp size={22} strokeWidth={1.5} className="text-action" aria-hidden />
      <span className="max-w-full truncate text-sm font-medium">{chosen ?? 'Choose a file or drop it here'}</span>
      <span className="text-xs text-muted">{hint}</span>
      {/* The invisible input covers the area, so the browser handles the drop itself. */}
      <input ref={inputRef} type="file" name={name} accept={accept} onChange={(event) => setChosen(event.target.files?.[0]?.name ?? null)} className="absolute inset-0 cursor-pointer opacity-0" />
    </label>
  );
}

export interface DraftQuestion {
  question: string;
  options: string[];
  answer: string;
  explanation?: string;
}

/** AI-written questions with the proposed answer marked, for a teacher to check. */
export function DraftQuestions({ questions }: { questions: DraftQuestion[] }) {
  return (
    <ol className="space-y-3">
      {questions.map((question, index) => (
        <li key={index} className="ai-draft p-4">
          <p className="font-medium leading-snug">
            <span className="mr-2 text-violet-ink">{index + 1}</span>
            {question.question}
          </p>
          <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
            {question.options.map((option) => {
              const right = option === question.answer;
              return (
                <li key={option} className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-sm', right ? 'bg-green-soft font-medium text-green-ink' : 'bg-sheet text-slate-700')}>
                  {right ? <Check size={15} strokeWidth={2.5} aria-label="Proposed answer" /> : null}
                  {option}
                </li>
              );
            })}
          </ul>
          {question.explanation ? <p className="mt-2.5 text-xs text-muted">{question.explanation}</p> : null}
        </li>
      ))}
    </ol>
  );
}

const THUMB = 24;

/**
 * A slider that follows the pointer from press to release, wherever it goes. The area
 * around the track handles the pointer; the native input draws it and handles the keyboard.
 */
export function Slider({ label, value, min, max, onChange, className, valueText }: { label: string; valueText?: string; value: number; min: number; max: number; onChange: (value: number) => void; className?: string }) {
  const input = useRef<HTMLInputElement>(null);

  function follow(event: PointerEvent<HTMLDivElement>) {
    const box = input.current!.getBoundingClientRect();
    const share = (event.clientX - box.left - THUMB / 2) / (box.width - THUMB);
    onChange(Math.round(min + Math.min(1, Math.max(0, share)) * (max - min)));
  }

  return (
    <div
      className={cn('flex h-12 cursor-pointer touch-pan-y select-none items-center', className)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        input.current?.focus({ preventScroll: true });
        follow(event);
      }}
      // Without this the browser may start dragging selected text instead.
      onMouseDown={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) follow(event);
      }}
    >
      <input
        ref={input}
        type="range"
        aria-label={label}
        aria-valuetext={valueText}
        disabled={max <= min}
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="pointer-events-none h-8 w-full"
      />
    </div>
  );
}

/** The dark lead panel at the top of a page. */
export function DeepPanel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('deep rounded-3xl p-6 shadow-float sm:p-7', className)}>{children}</div>;
}
