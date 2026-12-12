import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { ROLE_LABEL, useAuth, type Role } from '../lib/auth';
import { initials } from '../lib/format';
import { cn } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  roles: Role[];
}

const NAV: Array<{ group: string; items: NavItem[] }> = [
  {
    group: 'Workspace',
    items: [
      { to: '/', label: 'Dashboard', icon: '▦', roles: ['student', 'teacher', 'hod', 'admin'] },
      { to: '/courses', label: 'Courses', icon: '▤', roles: ['student', 'teacher', 'hod', 'admin'] },
      { to: '/timetable', label: 'Timetable', icon: '▦', roles: ['student', 'teacher', 'hod', 'admin'] },
    ],
  },
  {
    group: 'Academics',
    items: [
      { to: '/attendance', label: 'Attendance', icon: '✓', roles: ['student', 'teacher', 'hod'] },
      { to: '/assignments', label: 'Assignments', icon: '✎', roles: ['student', 'teacher', 'hod'] },
      { to: '/announcements', label: 'Announcements', icon: '◈', roles: ['student', 'teacher', 'hod', 'admin'] },
      { to: '/exams', label: 'Examinations', icon: '◷', roles: ['student', 'teacher', 'hod', 'admin'] },
      { to: '/history', label: 'Academic history', icon: '≡', roles: ['student'] },
    ],
  },
  {
    group: 'Intelligence',
    items: [
      { to: '/tutor', label: 'AI tutor', icon: '✦', roles: ['student', 'teacher', 'hod'] },
      { to: '/quizzes', label: 'AI studio', icon: '◇', roles: ['teacher', 'hod', 'admin'] },
      { to: '/reports', label: 'Reports', icon: '⤓', roles: ['hod', 'admin'] },
    ],
  },
  {
    group: 'Administration',
    items: [
      { to: '/admin/users', label: 'Users & roles', icon: '⚇', roles: ['admin'] },
      { to: '/admin/academic', label: 'Academic setup', icon: '⚙', roles: ['admin'] },
      { to: '/admin/audit', label: 'Audit log', icon: '⌘', roles: ['admin'] },
    ],
  },
];

export function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  if (!user) return null;

  const groups = NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.roles.includes(user.role)),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="min-h-screen lg:flex">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          menuOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label="Main navigation"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-600 text-sm font-bold text-white">SL</div>
          <div>
            <p className="text-sm font-semibold leading-tight text-slate-900">SmartLearn</p>
            <p className="text-[11px] text-slate-500">Academic automation</p>
          </div>
        </div>

        <nav className="sidebar-scroll flex-1 overflow-y-auto px-3 py-4">
          {groups.map((group) => (
            <div key={group.group} className="mb-4">
              <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {group.group}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.to === '/'}
                      onClick={() => setMenuOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition',
                          isActive
                            ? 'bg-brand-50 font-medium text-brand-700'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                        )
                      }
                    >
                      <span aria-hidden className="w-4 text-center text-xs text-slate-400">
                        {item.icon}
                      </span>
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-100 p-3">
          <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
              {initials(user.full_name)}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-800">{user.full_name}</p>
              <p className="truncate text-[11px] text-slate-500">{ROLE_LABEL[user.role]}</p>
            </div>
          </div>
          <div className="mt-1 flex gap-1">
            <NavLink to="/profile" className="flex-1 rounded-md px-2 py-1.5 text-center text-xs text-slate-600 hover:bg-slate-50">
              Profile
            </NavLink>
            <button
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="flex-1 rounded-md px-2 py-1.5 text-center text-xs text-rose-600 hover:bg-rose-50"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {menuOpen ? (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden"
          onClick={() => setMenuOpen(false)}
        />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:px-8">
          <button
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm lg:hidden"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation"
          >
            ☰
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-500">
              {user.semester_number ? `Semester ${user.semester_number}` : 'SmartLearn'}
              {user.department_name ? ` · ${user.department_name}` : ''}
            </p>
          </div>
          <span className="hidden rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600 sm:inline">
            {user.institutional_id}
          </span>
          <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">
            {ROLE_LABEL[user.role]}
          </span>
        </header>
        <main id="main" className="flex-1 px-4 py-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
        <footer className="border-t border-slate-200 px-4 py-3 text-xs text-slate-400 lg:px-8">
          SmartLearn prototype · AI answers are advisory and need teacher review. Official marks and attendance come only from validated records.
        </footer>
      </div>
    </div>
  );
}

export function RoleNote({ children }: { children: ReactNode }) {
  return <div className="mb-4 rounded-lg border border-brand-100 bg-brand-50/60 px-3 py-2 text-xs text-brand-800">{children}</div>;
}
