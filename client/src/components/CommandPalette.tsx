import { Command } from 'cmdk';
import { BookOpen, NotebookPen, Search, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';

export interface PaletteLink {
  to: string;
  label: string;
  icon: LucideIcon;
}

/** Ctrl+K: jump to any page, course or assignment the user can open. */
export function CommandPalette({ open, onOpenChange, pages }: { open: boolean; onOpenChange: (open: boolean) => void; pages: PaletteLink[] }) {
  const navigate = useNavigate();
  const [courses, setCourses] = useState<Array<{ id: number; code: string; title: string }>>([]);
  const [work, setWork] = useState<Array<{ id: number; title: string; code: string }>>([]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    api.get<{ courses: typeof courses }>('/courses').then((data) => setCourses(data.courses)).catch(() => undefined);
    api.get<{ assignments: typeof work }>('/assignments').then((data) => setWork(data.assignments)).catch(() => undefined);
  }, [open]);

  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Search SmartLearn"
      overlayClassName="fixed inset-0 z-50 bg-[#0d1330]/50 backdrop-blur-sm"
      contentClassName="palette fixed left-1/2 top-[12vh] z-50 w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-2xl border border-rule bg-sheet shadow-float"
    >
      <div className="flex items-center gap-3 border-b border-rule px-5">
        <Search size={20} strokeWidth={1.75} className="text-muted" aria-hidden />
        <Command.Input placeholder="Search pages, courses and assignments" className="h-14 w-full bg-transparent outline-none placeholder:text-muted" />
        <kbd className="rounded-md border border-rule px-1.5 py-0.5 font-sans text-xs text-muted">Esc</kbd>
      </div>
      <Command.List className="max-h-[52vh] overflow-y-auto p-2">
        <Command.Empty className="px-4 py-10 text-center text-muted">Nothing matches. Try a course code or a page name.</Command.Empty>
        <Command.Group heading="Pages">
          {pages.map((page) => (
            <Row key={page.to} icon={page.icon} text={page.label} onSelect={() => go(page.to)} />
          ))}
        </Command.Group>
        {courses.length ? (
          <Command.Group heading="Courses">
            {courses.map((course) => (
              <Row key={course.id} icon={BookOpen} text={course.title} detail={course.code} onSelect={() => go(`/courses/${course.id}`)} />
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
