import { Quote, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from './ui';

export interface Source {
  document_id: string;
  title: string;
  chunk_index: number;
  snippet: string;
  quotes?: string[];
}

export interface Exchange {
  id: string;
  question: string;
  answer: string;
  sources: Source[];
  /** 'local' or a hosted model wrote it, 'quotes' are sentences of the notes. */
  provider?: string;
}

const explained = (exchange: Exchange) => exchange.provider !== undefined && !['quotes', 'none'].includes(exchange.provider);

export function Question({ children }: { children: string }) {
  return <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-linear-to-b from-[#3f66ec] to-[#2147cf] px-5 py-3 font-medium text-white shadow-lift">{children}</p>;
}

export function ExchangeView({ exchange }: { exchange: Exchange }) {
  const [open, setOpen] = useState<number | null>(null);

  if (!exchange.sources.length) {
    return (
      <article className="space-y-3">
        <Question>{exchange.question}</Question>
        <div className="max-w-[42rem] rounded-2xl bg-amber-soft p-5 text-amber-ink">
          <p className="font-semibold">Your notes do not cover this.</p>
          <p className="mt-1">Try the words your teacher uses for the topic, or ask your teacher to add notes on it.</p>
        </div>
      </article>
    );
  }

  return (
    <article className="space-y-3">
      <Question>{exchange.question}</Question>
      <div className="ai-draft max-w-[46rem] p-5 sm:p-6">
        <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-violet-soft px-3 py-1 text-xs font-medium text-violet-ink">
          {explained(exchange) ? <Sparkles size={14} strokeWidth={2} aria-hidden /> : <Quote size={14} strokeWidth={2} aria-hidden />}
          {explained(exchange) ? 'Explained by AI from your notes' : 'Quoted from your notes'}
        </p>
        <p className="whitespace-pre-wrap leading-[1.75]">
          <Cited text={exchange.answer} count={exchange.sources.length} onOpen={setOpen} />
        </p>
        <h3 className="mt-5 font-semibold">Where this came from</h3>
        <ol className="mt-2 space-y-2">
          {exchange.sources.map((source, index) => (
            <li key={`${source.document_id}-${source.chunk_index}`} className="overflow-hidden rounded-xl border border-rule bg-sheet">
              <button
                type="button"
                aria-expanded={open === index}
                onClick={() => setOpen(open === index ? null : index)}
                className={cn('flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50', open === index && 'font-medium')}
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-violet-solid text-xs font-semibold text-white">{index + 1}</span>
                {source.title}, part {source.chunk_index + 1}
              </button>
              {open === index ? (
                <blockquote className="whitespace-pre-line border-t border-rule px-4 py-3 font-serif text-sm leading-[1.75]">
                  <Marked text={source.snippet} quotes={source.quotes ?? []} />
                </blockquote>
              ) : null}
            </li>
          ))}
        </ol>
      </div>
    </article>
  );
}

/** The passage with the quoted words marked. Line breaks of the note may fall inside a quote. */
function Marked({ text, quotes }: { text: string; quotes: string[] }): ReactNode {
  const patterns = quotes.map((quote) => quote.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')).filter(Boolean);
  if (!patterns.length) return text;
  return text.split(new RegExp(`(${patterns.join('|')})`, 'gi')).map((part, index) =>
    index % 2 ? (
      <mark key={index} className="rounded bg-violet-soft px-0.5 text-violet-ink">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

/** Turns [1] style markers into buttons that open the quoted note. */
function Cited({ text, count, onOpen }: { text: string; count: number; onOpen: (index: number) => void }): ReactNode {
  return text.split(/(\[\d+\])/).map((part, index) => {
    const number = Number(/^\[(\d+)\]$/.exec(part)?.[1]);
    if (!number || number > count) return part;
    return (
      <button
        key={index}
        type="button"
        onClick={() => onOpen(number - 1)}
        aria-label={`Show source ${number}`}
        className="mx-0.5 inline-grid h-6 min-w-6 place-items-center rounded-md bg-violet-soft px-1 text-xs font-semibold text-violet-ink hover:bg-violet-solid hover:text-white"
      >
        {number}
      </button>
    );
  });
}
