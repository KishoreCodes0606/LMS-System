import { Navigate, Route, Routes } from 'react-router-dom';
import type { ReactElement } from 'react';
import { useAuth, type Role } from './lib/auth';
import { AppShell } from './components/Layout';
import { LoadingBlock } from './components/ui';
import LoginPage from './pages/Login';
import DashboardPage from './pages/Dashboard';
import CoursesPage from './pages/Courses';
import CourseDetailPage from './pages/CourseDetail';
import TimetablePage from './pages/Timetable';
import AttendancePage from './pages/Attendance';
import AssignmentsPage from './pages/Assignments';
import AssignmentDetailPage from './pages/AssignmentDetail';
import AnnouncementsPage from './pages/Announcements';
import ExamsPage from './pages/Exams';
import TutorPage from './pages/Tutor';
import QuizzesPage from './pages/Quizzes';
import QuizPage from './pages/Quiz';
import QrAttendancePage from './pages/QrAttendance';
import CalendarPage from './pages/Calendar';
import DocumentsPage from './pages/Documents';
import HistoryPage from './pages/History';
import ProfilePage from './pages/Profile';
import ReportsPage from './pages/Reports';
import UsersAdminPage from './pages/admin/Users';
import AcademicAdminPage from './pages/admin/Academic';
import AuditPage from './pages/admin/Audit';
import AdminResultsPage from './pages/admin/Results';
import SettingsPage from './pages/Settings';
import NotificationsPage from './pages/Notifications';
import ResultSheetPage from './pages/ResultSheet';
import InsightsPage from './pages/Insights';

function Protected({ roles, children }: { roles?: Role[]; children: ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingBlock label="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const { user, loading } = useAuth();

  return (
    <Routes>
      <Route path="/login" element={user && !loading ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route
        element={
          <Protected>
            <AppShell />
          </Protected>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="/courses" element={<CoursesPage />} />
        <Route path="/courses/:id" element={<CourseDetailPage />} />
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
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/documents" element={<Protected roles={['student']}><DocumentsPage /></Protected>} />
        <Route path="/history" element={<Protected roles={['student']}><HistoryPage /></Protected>} />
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
  );
}
