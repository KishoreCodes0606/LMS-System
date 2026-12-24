import {
  Bell,
  Blocks,
  BookOpen,
  Building2,
  CalendarDays,
  ClipboardCheck,
  Download,
  FileClock,
  FileText,
  History,
  Keyboard,
  Lamp,
  LayoutList,
  LineChart,
  ListChecks,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  MessageCircleQuestion,
  MessageSquareWarning,
  NotebookPen,
  NotebookTabs,
  PencilRuler,
  QrCode,
  Radio,
  Repeat2,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Table2,
  Trophy,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { confirmAction } from '../lib/confirm';
import { ROLE_LABEL, useAuth, type Role } from '../lib/auth';
import type { Tone } from '../lib/tones';
import { api } from '../lib/api';
import { clearAllDrafts, hasUnsentAnswers } from '../lib/quizAutosave';
import { Avatar } from './Avatar';
import type { PaletteAction } from './CommandPalette';
import { GoHint, ShortcutHelp } from './ShortcutHelp';
import { useShortcuts, type Shortcut } from '../lib/shortcuts';
import { ErrorBoundary } from './ErrorBoundary';
import { EASE, SPRING } from './motion';
import { LoadingBlock, cn } from './ui';
import { toggleTheme, useTheme } from '../lib/theme';
import { BCETLogo, INSTITUTION_SHORT } from './BCETLogo';

const CommandPalette = lazy(() => import('./CommandPalette'));

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  tone: Tone;
}

/** A destination. Its first item is the landing page; the others open inside it. */
interface NavSection {
  label: string;
  icon: LucideIcon;
  tone: Tone;
  items: NavItem[];
}

const item = (to: string, label: string, icon: LucideIcon, tone: Tone): NavItem => ({ to, label, icon, tone });

const STUDENT_NAV: NavSection[] = [
  {
    label: 'Today',
    icon: LayoutList,
    tone: 'blue',
    items: [
      item('/', 'Today', LayoutList, 'blue'),
      item('/timetable', 'Timetable', Table2, 'blue'),
      item('/calendar', 'Calendar', CalendarDays, 'blue'),
      item('/focus', 'Focus', Lamp, 'amber'),
      item('/qr-attendance', 'Check in', QrCode, 'green'),
      item('/announcements', 'Notices', Megaphone, 'sky'),
    ],
  },
  {
    label: 'Subjects',
    icon: BookOpen,
    tone: 'orange',
    items: [
      item('/subjects', 'All subjects', BookOpen, 'blue'),
      item('/practice', 'Practice', Repeat2, 'violet'),
      item('/assignments', 'Assignments', NotebookPen, 'orange'),
      item('/quiz', 'Quizzes', ListChecks, 'orange'),
      item('/exams', 'Examinations', FileClock, 'pink'),
    ],
  },
  { label: 'Tutor', icon: MessageCircleQuestion, tone: 'violet', items: [item('/tutor', 'Tutor', MessageCircleQuestion, 'violet')] },
  {
    label: 'Records',
    icon: NotebookTabs,
    tone: 'green',
    items: [
      item('/attendance', 'Attendance', ClipboardCheck, 'green'),
      item('/results', 'Result sheet', Trophy, 'amber'),
      item('/planner', 'Planner', SlidersHorizontal, 'green'),
      item('/corrections', 'Corrections', MessageSquareWarning, 'pink'),
      item('/insights', 'Insights', LineChart, 'violet'),
      item('/history', 'Academic history', History, 'sky'),
      item('/documents', 'Documents', Download, 'sky'),
    ],
  },
];

const teaching = [
  item('/subjects', 'Subjects', BookOpen, 'blue'),
  item('/timetable', 'Timetable', Table2, 'blue'),
  item('/assignments', 'Assignments', NotebookPen, 'orange'),
  item('/quiz', 'Quizzes', ListChecks, 'orange'),
  item('/exams', 'Examinations', FileClock, 'pink'),
  item('/corrections', 'Corrections', MessageSquareWarning, 'pink'),
  item('/history', 'Finished classes', History, 'sky'),
];

const STAFF_NAV: Record<Exclude<Role, 'student'>, NavSection[]> = {
  teacher: [
    {
      label: 'Today',
      icon: LayoutList,
      tone: 'blue',
      items: [
        item('/', 'Today', LayoutList, 'blue'),
        item('/attendance', 'Attendance register', ClipboardCheck, 'green'),
        item('/qr-attendance', 'QR check-in', QrCode, 'green'),
        item('/pulse', 'Class question', Radio, 'blue'),
        item('/announcements', 'Notices', Megaphone, 'sky'),
      ],
    },
    { label: 'Teaching', icon: BookOpen, tone: 'blue', items: teaching },
    {
      label: 'Assistant',
      icon: PencilRuler,
      tone: 'violet',
      items: [item('/quizzes', 'Question drafts', PencilRuler, 'violet'), item('/tutor', 'Tutor', MessageCircleQuestion, 'violet')],
    },
  ],
  hod: [
    {
      label: 'Department',
      icon: Building2,
      tone: 'blue',
      items: [
        item('/', 'Overview', LayoutList, 'blue'),
        item('/setup', 'Class setup', Blocks, 'violet'),
        item('/attendance', 'Attendance', ClipboardCheck, 'green'),
        item('/admin/results', 'Results', Trophy, 'amber'),
        item('/reports', 'Reports', Download, 'orange'),
        item('/announcements', 'Notices', Megaphone, 'sky'),
        item('/qr-attendance', 'QR check-in', QrCode, 'green'),
        item('/pulse', 'Class question', Radio, 'blue'),
      ],
    },
    { label: 'Teaching', icon: BookOpen, tone: 'blue', items: teaching },
    {
      label: 'Assistant',
      icon: PencilRuler,
      tone: 'violet',
      items: [item('/quizzes', 'Question drafts', PencilRuler, 'violet'), item('/tutor', 'Tutor', MessageCircleQuestion, 'violet')],
    },
  ],
  admin: [
    {
      label: 'Institution',
      icon: Building2,
      tone: 'blue',
      items: [
        item('/', 'Overview', LayoutList, 'blue'),
        item('/admin/users', 'Users and roles', Users, 'sky'),
        item('/admin/academic', 'Academic setup', Building2, 'pink'),
        item('/setup', 'Class setup', Blocks, 'violet'),
        item('/admin/results', 'Results', Trophy, 'amber'),
        item('/reports', 'Reports', Download, 'orange'),
        item('/announcements', 'Notices', Megaphone, 'sky'),
      ],
    },
    {
      label: 'Teaching',
      icon: BookOpen,
      tone: 'blue',
      items: [
        ...teaching,
        item('/qr-attendance', 'QR check-in', QrCode, 'green'),
        item('/pulse', 'Class question', Radio, 'blue'),
        item('/quizzes', 'Question drafts', PencilRuler, 'violet'),
      ],
    },
    {
      label: 'System',
      icon: Settings,
      tone: 'violet',
      items: [item('/admin/settings', 'Settings', Settings, 'violet'), item('/admin/audit', 'Audit log', FileText, 'orange')],
    },
  ],
};

const matches = (path: string, to: string) => (to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`));

export function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const { dark } = useTheme();
  const [institution, setInstitution] = useState(INSTITUTION_SHORT);

  useEffect(() => {
    // The sidebar name comes from the settings table so an administrator can
    // rename the institution without a code change. The constant is the fallback.
    api
      .get<{ settings: { institution_short?: string } }>('/settings')
      .then((data) => {
        const short = data?.settings?.institution_short?.trim();
        if (short) setInstitution(short);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => setMenuOpen(false), [pathname]);

  const role = user?.role;
  const go = (key: string, label: string, to: string): Shortcut => ({
    keys: `g ${key}`,
    label,
    group: 'go',
    run: () => {
      navigate(to);
      // Move the keyboard with the page, so the next Tab starts at its top.
      window.setTimeout(() => document.getElementById('main')?.focus({ preventScroll: true }), 60);
    },
  });
  useShortcuts([
    { keys: 'ctrl+k', label: 'Search or do something', group: 'everywhere', run: () => setPaletteOpen((now) => !now) },
    { keys: '/', label: 'Search', group: 'everywhere', run: () => setPaletteOpen(true) },
    { keys: 'ctrl+/', label: 'This list', group: 'everywhere', run: () => setHelpOpen((now) => !now) },
    { keys: '?', label: 'This list', group: 'everywhere', run: () => setHelpOpen(true) },
    { keys: 'esc', label: 'Close what is open', group: 'everywhere' },
    go('t', role === 'student' || role === 'teacher' ? 'Today' : 'Overview', '/'),
    go('c', 'Subjects', '/subjects'),
    go('n', 'Notifications', '/notifications'),
    ...(role === 'student' ? [go('p', 'Practice', '/practice'), go('w', 'What-if planner', '/planner'), go('f', 'Focus', '/focus')] : []),
    ...(role === 'hod' || role === 'admin' ? [go('s', 'Class setup', '/setup')] : []),
    ...(role === 'teacher' || role === 'hod' ? [go('a', 'Attendance', '/attendance'), go('u', 'Class question', '/pulse')] : []),
  ]);

  if (!user) return null;

  const isStudent = user.role === 'student';
  const sections = user.role === 'student' ? STUDENT_NAV : STAFF_NAV[user.role];
  const current = sections.find((section) => section.items.some((entry) => matches(pathname, entry.to)));

  async function signOut() {
    // Phones are shared: answers must not stay behind, and must not vanish silently.
    if (hasUnsentAnswers() && !(await confirmAction({ title: 'Some quiz answers are not sent yet', body: 'Signing out deletes them from this device.', action: 'Sign out', danger: true }))) return;
    clearAllDrafts();
    logout();
    navigate('/login');
  }

  const pages = [...sections.flatMap((section) => section.items), { to: '/profile', label: 'Profile', icon: Users }];
  const actions: PaletteAction[] = [
    ...(isStudent
      ? [
          { label: 'Start practice', icon: Repeat2, words: 'revise questions quiz', run: () => navigate('/practice') },
          { label: 'Start a focus session', icon: Lamp, words: 'study timer', run: () => navigate('/focus') },
          { label: 'Plan attendance and marks', icon: SlidersHorizontal, words: 'what if percentage', run: () => navigate('/planner') },
        ]
      : user.role === 'admin'
        ? []
        : [{ label: 'Ask the class a question', icon: Radio, words: 'poll pulse vote', run: () => navigate('/pulse') }]),
    { label: dark ? 'Use the light theme' : 'Use the dark theme', icon: dark ? Sun : Moon, words: 'dark light mode appearance', run: toggleTheme },
    { label: 'Show keyboard shortcuts', icon: Keyboard, words: 'keys help', run: () => setHelpOpen(true) },
  ];
  const here = pages.find((entry) => matches(pathname, entry.to));

  return (
    <div className="min-h-screen lg:flex">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-sheet focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>
      {paletteOpen ? (
        <Suspense fallback={null}>
          <CommandPalette open onOpenChange={setPaletteOpen} pages={pages} actions={actions} />
        </Suspense>
      ) : null}
      {helpOpen ? <ShortcutHelp onClose={() => setHelpOpen(false)} /> : null}
      <GoHint />

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 w-[17rem] p-3 transition-transform duration-300 ease-out lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          menuOpen ? 'translate-x-0' : 'invisible -translate-x-full lg:visible',
        )}
      >
        <div className="deep flex h-full flex-col rounded-3xl shadow-float">
          <div className="flex items-center gap-3 px-5 pb-4 pt-5">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white">
              <BCETLogo height={34} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-tight tracking-tight">SmartLearn</p>
              <p className="truncate text-xs text-on-deep-soft">{institution}</p>
            </div>
            <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu" className="grid h-11 w-11 place-items-center rounded-lg lg:hidden">
              <X size={20} strokeWidth={1.75} aria-hidden />
            </button>
          </div>

          <nav className="sidebar-scroll flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
            {isStudent
              ? sections.map((section) => (
                  <div key={section.label} className="mb-1">
                    <SideLink to={section.items[0].to} label={section.label} icon={section.icon} active={section === current} />
                    {section === current && section.items.length > 1 ? (
                      <motion.ul initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} transition={{ duration: 0.28, ease: EASE }} className="overflow-hidden pl-[1.45rem]">
                        {section.items.slice(section.items[0].label === section.label ? 1 : 0).map((entry) => (
                          <li key={entry.to} className="border-l border-white/15 pl-3 first:mt-1 last:mb-3">
                            <Link
                              to={entry.to}
                              aria-current={matches(pathname, entry.to) ? 'page' : undefined}
                              className={cn(
                                'flex min-h-9 items-center rounded-lg px-3 text-sm transition-colors',
                                matches(pathname, entry.to) ? 'font-medium text-white' : 'text-on-deep-soft hover:text-white',
                              )}
                            >
                              {entry.label}
                            </Link>
                          </li>
                        ))}
                      </motion.ul>
                    ) : null}
                  </div>
                ))
              : sections.map((section) => (
                  <div key={section.label} className="mb-4">
                    <p className="px-3 pb-1 text-xs text-on-deep-soft">{section.label}</p>
                    <ul>
                      {section.items.map((entry) => (
                        <li key={entry.to}>
                          <SideLink {...entry} active={matches(pathname, entry.to)} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
          </nav>

          <button type="button" onClick={() => setHelpOpen(true)} className="mx-3 mb-2 hidden min-h-10 items-center gap-2.5 rounded-lg px-3 text-xs text-on-deep-soft hover:text-white lg:flex">
            <Keyboard size={16} strokeWidth={1.75} aria-hidden />
            Keyboard shortcuts
          </button>
          <div className="glass m-3 mt-0 flex items-center gap-1 p-1.5">
            <Link to="/profile" className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 hover:bg-white/10">
              <Avatar name={user.full_name} className="h-9 w-9" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium leading-tight">{user.full_name}</span>
                <span className="block truncate text-xs text-on-deep-soft">{ROLE_LABEL[user.role]}</span>
              </span>
            </Link>
            <button type="button" onClick={toggleTheme} aria-label={dark ? 'Use the light theme' : 'Use the dark theme'} title={dark ? 'Light theme' : 'Dark theme'} className="grid h-11 w-9 shrink-0 place-items-center rounded-lg text-on-deep-soft hover:bg-white/10 hover:text-white">
              {dark ? <Sun size={18} strokeWidth={1.75} aria-hidden /> : <Moon size={18} strokeWidth={1.75} aria-hidden />}
            </button>
            <button type="button" onClick={signOut} aria-label="Sign out" title="Sign out" className="grid h-11 w-10 shrink-0 place-items-center rounded-lg text-on-deep-soft hover:bg-white/10 hover:text-white">
              <LogOut size={18} strokeWidth={1.75} aria-hidden />
            </button>
          </div>
        </div>
      </aside>

      {menuOpen ? (
        <button aria-label="Close menu" className="fixed inset-0 z-30 bg-[#060912]/60 lg:hidden" onClick={() => setMenuOpen(false)} />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="page-header sticky top-0 z-20 flex items-center gap-2 px-4 py-2.5 lg:px-8 lg:py-3">
          <button
            type="button"
            className="-ml-2 grid h-11 w-11 place-items-center rounded-lg text-ink lg:hidden"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            aria-expanded={menuOpen}
          >
            <Menu size={22} strokeWidth={1.75} aria-hidden />
          </button>
          <p className="min-w-0 flex-1 truncate text-sm text-muted">
            <span className="max-md:hidden">
              {[user.department_name, user.semester_number ? `Semester ${user.semester_number}` : null, user.section_name ? `Section ${user.section_name}` : null]
                .filter(Boolean)
                .join(', ')}
            </span>
            <span className="font-medium text-ink md:hidden">{here?.label}</span>
          </p>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex h-10 items-center gap-2.5 rounded-xl border border-edge/50 well px-3 text-sm text-muted transition-colors hover:border-edge hover:text-ink md:w-64"
          >
            <Search size={17} strokeWidth={1.75} aria-hidden />
            <span className="flex-1 text-left max-md:sr-only">Search or jump to</span>
            <kbd className="keycap max-md:hidden">Ctrl K</kbd>
          </button>
          <NotificationBell />
        </header>

        {isStudent && current && current.items.length > 1 ? (
          <nav aria-label={current.label} className="flex gap-1 overflow-x-auto px-3 pb-1 [scrollbar-width:none] lg:hidden">
            {current.items.map((entry) => {
              const active = matches(pathname, entry.to);
              return (
                <Link
                  key={entry.to}
                  to={entry.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn('relative flex min-h-11 items-center whitespace-nowrap px-3.5 text-sm', active ? 'font-medium text-ink' : 'text-muted')}
                >
                  {active ? <motion.span layoutId="sub-pill" transition={SPRING} className="absolute inset-x-0 inset-y-1 rounded-xl bg-sheet shadow-lift" /> : null}
                  <span className="relative">{entry.label}</span>
                </Link>
              );
            })}
          </nav>
        ) : null}

        <motion.main
          id="main"
          tabIndex={-1}
          key={pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: EASE }}
          className={cn('mx-auto w-full max-w-[92rem] flex-1 outline-none px-4 pb-10 pt-3 lg:px-8', isStudent && 'max-lg:pb-28')}
        >
          <ErrorBoundary>
            <Suspense fallback={<LoadingBlock label="Opening" />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </motion.main>
      </div>

      {isStudent ? (
        <nav aria-label="Main" className="no-print fixed inset-x-3 bottom-3 z-20 grid grid-cols-4 rounded-2xl border border-white/10 bg-[#141c4a] p-1.5 text-white shadow-float lg:hidden">
          {sections.map((section) => (
            <Link
              key={section.label}
              to={section.items[0].to}
              aria-current={section === current ? 'page' : undefined}
              className={cn('relative flex min-h-13 flex-col items-center justify-center gap-0.5 text-xs', section === current ? 'font-medium' : 'text-on-deep-soft')}
            >
              {section === current ? <motion.span layoutId="tab-pill" transition={SPRING} className="absolute inset-0 rounded-xl bg-white/14" /> : null}
              <section.icon size={20} strokeWidth={1.75} aria-hidden className="relative" />
              <span className="relative">{section.label}</span>
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}

function SideLink({ to, label, icon: Icon, active }: Omit<NavItem, 'tone'> & { active: boolean }) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cn('relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors', active ? 'font-medium text-white' : 'text-on-deep hover:text-white')}
    >
      {active ? (
        <motion.span
          layoutId="side-pill"
          transition={SPRING}
          className="absolute inset-0 rounded-xl border border-white/15 bg-white/12 shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_8px_20px_-10px_rgb(0_0_0/0.6)]"
        />
      ) : null}
      <Icon size={19} strokeWidth={1.75} aria-hidden className="relative" />
      <span className="relative">{label}</span>
    </Link>
  );
}

function NotificationBell() {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      api
        .get<{ unread: number }>('/notifications/summary')
        .then((data) => {
          if (!cancelled) setUnread(data.unread ?? 0);
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 60_000);
    window.addEventListener('smartlearn:notifications', load);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('smartlearn:notifications', load);
    };
  }, []);

  return (
    <NavLink
      to="/notifications"
      aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      className="relative grid h-11 w-11 place-items-center rounded-lg text-muted hover:bg-slate-100 hover:text-ink"
    >
      <Bell size={20} strokeWidth={1.75} aria-hidden />
      {unread > 0 ? (
        <span className="absolute right-0.5 top-0.5 rounded-full bg-danger-fill px-1.5 text-xs font-semibold leading-4 text-white">
          {unread > 99 ? '99+' : unread}
        </span>
      ) : null}
    </NavLink>
  );
}

export function RoleNote({ children }: { children: ReactNode }) {
  return <div className="mb-4 rounded-lg border border-brand-100 bg-brand-50 px-3 py-2 text-xs text-brand-800">{children}</div>;
}
