import { Command, defaultFilter } from 'cmdk';
import { BookOpen, FileText, NotebookPen, ScrollText, Search, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';

export interface PaletteLink {
  to: string;
  label: string;
  icon: LucideIcon;
}

export interface PaletteAction {
  label: string;
  icon: LucideIcon;
  /** Other words someone might type. */
  words?: string;
  run: () => void;
}

const FOUND = 'found-';

interface Found {
  id: number;
  title: string;
  kind: 'notes' | 'past_paper';
  exam_year: number | null;
  course_id: number;
  code: string;
  snippet: string;
}

/** The server puts two private characters around the found words. */
function Snippet({ text }: { text: string }) {
  const parts: ReactNode[] = text.split('\uE000').map((part, at) => {
    if (!at) return part;
    const [word, ...rest] = part.split('\uE001');
    return (
      <span key={at}>
        <mark className="rounded-sm bg-amber-soft text-inherit">{word}</mark>
        {rest.join('')}
      </span>
    );
  });
  return <span className="line-clamp-2 text-xs leading-relaxed text-muted">{parts}</span>;
}

/** Ctrl+K: do something, or jump to any page, course or assignment the user can open. */
export default function CommandPalette({ open, onOpenChange, pages, actions }: { open: boolean; onOpenChange: (open: boolean) => void; pages: PaletteLink[]; actions: PaletteAction[] }) {
  const navigate = useNavigate();
  const [courses, setCourses] = useState<Array<{ id: number; code: string; title: string }>>([]);
  const [work, setWork] = useState<Array<{ id: number; title: string; code: string }>>([]);

  useEffect(() => {
    if (!open) return;
    api.get<{ courses: typeof courses }>('/courses').then((data) => setCourses(data.courses)).catch(() => undefined);
    api.get<{ assignments: typeof work }>('/assignments').then((data) => setWork(data.assignments)).catch(() => undefined);
  }, [open]);

  // Words inside notes and past papers. Only the answer to the last question counts.
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; results: Found[] }>({ query: '', results: [] });
  const asked = query.trim();
  useEffect(() => {
    if (!open || asked.length < 3) return;
    let current = true;
    const timer = window.setTimeout(() => {
      api
        .get<{ results: Found[] }>(`/search?q=${encodeURIComponent(asked.slice(0, 120))}`)
        .then((data) => current && setFound({ query: asked, results: data.results }))
        .catch(() => undefined);
    }, 220);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, asked]);
  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);
  const inside = asked.length >= 3 ? found.results : [];

  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Search SmartLearn"
      // The server matched these already. They come after every page and course that fits.
      filter={(value, search, keywords) => (value.startsWith(FOUND) ? 0.0001 : defaultFilter(value, search, keywords))}
      overlayClassName="fixed inset-0 z-50 bg-[#060912]/60"
      contentClassName="palette fixed left-1/2 top-[12vh] z-50 w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-2xl overlay"
    >
      <div className="flex items-center gap-3 border-b border-rule px-5">
        <Search size={20} strokeWidth={1.75} className="text-muted" aria-hidden />
        <Command.Input value={query} onValueChange={setQuery} placeholder="Search pages, subjects and inside your notes" className="h-14 w-full bg-transparent outline-none placeholder:text-muted" />
        <kbd className="keycap">Esc</kbd>
      </div>
      <Command.List className="max-h-[52vh] overflow-y-auto p-2">
        <Command.Empty className="px-4 py-10 text-center text-muted">{asked.length >= 3 && found.query !== asked ? 'Searching your notes' : 'Nothing matches. Try a subject code, a page name or a word from your notes.'}</Command.Empty>
        <Command.Group heading="Do">
          {actions.map((action) => (
            <Row
              key={action.label}
              icon={action.icon}
              text={action.label}
              value={`${action.label} ${action.words ?? ''}`}
              onSelect={() => {
                onOpenChange(false);
                action.run();
              }}
            />
          ))}
        </Command.Group>
        <Command.Group heading="Pages">
          {pages.map((page) => (
            <Row key={page.to} icon={page.icon} text={page.label} onSelect={() => go(page.to)} />
          ))}
        </Command.Group>
        {courses.length ? (
          <Command.Group heading="Subjects">
            {courses.map((course) => (
              <Row key={course.id} icon={BookOpen} text={course.title} detail={course.code} onSelect={() => go(`/subjects/${course.id}`)} />
            ))}
          </Command.Group>
        ) : null}
        {work.length ? (
          <Command.Group heading="Assignments">
            {work.map((row) => (
              <Row key={row.id} icon={NotebookPen} text={row.title} detail={row.code} value={`${row.title} ${row.code} ${row.id}`} onSelect={() => go(`/assignments/${row.id}`)} />
            ))}
          </Command.Group>
        ) : null}
        {inside.length ? (
          <Command.Group heading="Inside notes and past papers">
            {inside.map((row) => (
              <Command.Item
                key={row.id}
                value={`${FOUND}${row.id}`}
                onSelect={() => go(`/subjects/${row.course_id}?note=${row.id}&find=${encodeURIComponent(asked)}`)}
                className="flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-sm data-[selected=true]:bg-blue-soft data-[selected=true]:text-blue-ink"
              >
                {row.kind === 'notes' ? <FileText size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden /> : <ScrollText size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{row.title}</span>
                  <Snippet text={row.snippet} />
                </span>
                <span className="shrink-0 text-xs text-muted">{row.kind === 'notes' ? row.code : `${row.code}, ${row.exam_year}`}</span>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}
      </Command.List>
    </Command.Dialog>
  );
}

function Row({ icon: Icon, text, detail, value, onSelect }: { icon: LucideIcon; text: string; detail?: string; value?: string; onSelect: () => void }) {
  return (
    <Command.Item
      value={value ?? `${text} ${detail ?? ''}`}
      onSelect={onSelect}
      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm data-[selected=true]:bg-blue-soft data-[selected=true]:text-blue-ink"
    >
      <Icon size={18} strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {detail ? <span className="text-xs text-muted">{detail}</span> : null}
    </Command.Item>
  );
}
