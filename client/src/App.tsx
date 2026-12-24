import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactElement } from 'react';
import { ConfirmHost } from './components/ConfirmHost';
import { useAuth, type Role } from './lib/auth';
import { AppShell } from './components/Layout';
import { LoadingBlock } from './components/ui';
import LoginPage from './pages/Login';
import FirstPasswordPage from './pages/FirstPassword';

// Each page is downloaded when it is first opened.
const DashboardPage = lazy(() => import('./pages/Dashboard'));
const CoursesPage = lazy(() => import('./pages/Courses'));
const CourseDetailPage = lazy(() => import('./pages/CourseDetail'));
const TimetablePage = lazy(() => import('./pages/Timetable'));
const AttendancePage = lazy(() => import('./pages/Attendance'));
const AssignmentsPage = lazy(() => import('./pages/Assignments'));
const AssignmentDetailPage = lazy(() => import('./pages/AssignmentDetail'));
const AnnouncementsPage = lazy(() => import('./pages/Announcements'));
const ExamsPage = lazy(() => import('./pages/Exams'));
const TutorPage = lazy(() => import('./pages/Tutor'));
const QuizzesPage = lazy(() => import('./pages/Quizzes'));
const QuizPage = lazy(() => import('./pages/Quiz'));
const QrAttendancePage = lazy(() => import('./pages/QrAttendance'));
const CalendarPage = lazy(() => import('./pages/Calendar'));
const DocumentsPage = lazy(() => import('./pages/Documents'));
const CorrectionsPage = lazy(() => import('./pages/Corrections'));
const HistoryPage = lazy(() => import('./pages/History'));
const ProfilePage = lazy(() => import('./pages/Profile'));
const ReportsPage = lazy(() => import('./pages/Reports'));
const UsersAdminPage = lazy(() => import('./pages/admin/Users'));
const AcademicAdminPage = lazy(() => import('./pages/admin/Academic'));
const AuditPage = lazy(() => import('./pages/admin/Audit'));
const AdminResultsPage = lazy(() => import('./pages/admin/Results'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const NotificationsPage = lazy(() => import('./pages/Notifications'));
const PracticePage = lazy(() => import('./pages/Practice'));
const PulsePage = lazy(() => import('./pages/Pulse'));
const PulseScreenPage = lazy(() => import('./pages/PulseScreen'));
const FocusPage = lazy(() => import('./pages/Focus'));
const PlannerPage = lazy(() => import('./pages/Planner'));
const ResultSheetPage = lazy(() => import('./pages/ResultSheet'));
const ClassSetupPage = lazy(() => import('./pages/setup/ClassSetup'));
const SectionSetupPage = lazy(() => import('./pages/setup/SectionSetup'));
const SemesterEndPage = lazy(() => import('./pages/setup/SemesterEnd'));
const PastClassesPage = lazy(() => import('./pages/PastClasses'));
const PastClassPage = lazy(() => import('./pages/PastClasses').then((module) => ({ default: module.PastClassPage })));
const InsightsPage = lazy(() => import('./pages/Insights'));

/** Fetch the code of a page while the pointer is still on its link. */
const AHEAD: Record<string, () => Promise<unknown>> = {
  '/': () => import('./pages/Dashboard'),
  '/subjects': () => import('./pages/Courses'),
  '/timetable': () => import('./pages/Timetable'),
  '/attendance': () => import('./pages/Attendance'),
  '/assignments': () => import('./pages/Assignments'),
  '/quiz': () => import('./pages/Quiz'),
  '/tutor': () => import('./pages/Tutor'),
  '/practice': () => import('./pages/Practice'),
  '/planner': () => import('./pages/Planner'),
  '/pulse': () => import('./pages/Pulse'),
  '/focus': () => import('./pages/Focus'),
  '/insights': () => import('./pages/Insights'),
  '/setup': () => import('./pages/setup/ClassSetup'),
  '/calendar': () => import('./pages/Calendar'),
};
document.addEventListener('pointerover', (event) => {
  const path = (event.target as Element).closest?.('a[href]')?.getAttribute('href')?.split('?')[0];
  if (path) void AHEAD[path]?.().catch(() => undefined);
});

function Protected({ roles, children }: { roles?: Role[]; children: ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingBlock label="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.must_change_password) return <FirstPasswordPage />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

function OldSubjectLink() {
  const { pathname, search } = useLocation();
  return <Navigate to={`${pathname.replace('/courses', '/subjects')}${search}`} replace />;
}

export default function App() {
  const { user, loading } = useAuth();

  return (
    <>
    <ConfirmHost />
    <Routes>
      <Route path="/login" element={user && !loading ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/pulse/screen" element={<Protected roles={['teacher', 'hod', 'admin']}><Suspense fallback={<LoadingBlock />}><PulseScreenPage /></Suspense></Protected>} />
      <Route
        element={
          <Protected>
            <AppShell />
          </Protected>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="/subjects" element={<CoursesPage />} />
        <Route path="/subjects/:id" element={<CourseDetailPage />} />
        {/* Links in older notices. */}
        <Route path="/courses/*" element={<OldSubjectLink />} />
        <Route path="/timetable" element={<TimetablePage />} />
        <Route path="/attendance" element={<Protected roles={['student', 'teacher', 'hod']}><AttendancePage /></Protected>} />
        <Route path="/assignments" element={<AssignmentsPage />} />
        <Route path="/assignments/:id" element={<AssignmentDetailPage />} />
        <Route path="/announcements" element={<AnnouncementsPage />} />
        <Route path="/exams" element={<ExamsPage />} />
        <Route path="/tutor" element={<Protected roles={['student', 'teacher', 'hod']}><TutorPage /></Protected>} />
        <Route path="/quizzes" element={<Protected roles={['teacher', 'hod', 'admin']}><QuizzesPage /></Protected>} />
        <Route path="/quiz" element={<QuizPage />} />
        <Route path="/qr-attendance" element={<QrAttendancePage />} />
        <Route path="/calendar" element={<Protected roles={['student']}><CalendarPage /></Protected>} />
        <Route path="/documents" element={<Protected roles={['student']}><DocumentsPage /></Protected>} />
        <Route path="/corrections" element={<CorrectionsPage />} />
        <Route path="/history" element={user?.role === 'student' ? <HistoryPage /> : <PastClassesPage />} />
        <Route path="/history/:section/:course" element={<PastClassPage />} />
        <Route path="/setup" element={<Protected roles={['hod', 'admin']}><ClassSetupPage /></Protected>} />
        <Route path="/setup/sections/:id" element={<Protected roles={['hod', 'admin']}><SectionSetupPage /></Protected>} />
        <Route path="/setup/batches/:id/finish" element={<Protected roles={['admin']}><SemesterEndPage /></Protected>} />
        <Route path="/practice" element={<Protected roles={['student']}><PracticePage /></Protected>} />
        <Route path="/pulse" element={<PulsePage />} />
        <Route path="/focus" element={<Protected roles={['student']}><FocusPage /></Protected>} />
        <Route path="/planner" element={<Protected roles={['student']}><PlannerPage /></Protected>} />
        <Route path="/results" element={<Protected roles={['student']}><ResultSheetPage /></Protected>} />
        <Route path="/insights" element={<Protected roles={['student']}><InsightsPage /></Protected>} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/reports" element={<Protected roles={['hod', 'admin']}><ReportsPage /></Protected>} />
        <Route path="/admin/users" element={<Protected roles={['admin']}><UsersAdminPage /></Protected>} />
        <Route path="/admin/academic" element={<Protected roles={['admin']}><AcademicAdminPage /></Protected>} />
        <Route path="/admin/results" element={<Protected roles={['admin', 'hod']}><AdminResultsPage /></Protected>} />
        <Route path="/admin/settings" element={<Protected roles={['admin']}><SettingsPage /></Protected>} />
        <Route path="/admin/audit" element={<Protected roles={['admin']}><AuditPage /></Protected>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
