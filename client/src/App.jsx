import { Route, Routes } from 'react-router-dom';
import AppLayout from './layouts/AppLayout';
import ProtectedRoute from './routes/ProtectedRoute';
import LoginPage from './pages/auth/LoginPage';
import ForgotPassword from './components/ForgotPassword';
import HomePage from './pages/HomePage';
import ProfilePage from './pages/profile/ProfilePage';
import NotificationsPage from './pages/notifications/NotificationsPage';
import NotFoundPage from './pages/NotFoundPage';
import AdvisingStudentsPage from './pages/advisingStudents/AdvisingStudentsPage';
import ScheduleAssignmentsPage from './pages/scheduleAssignments/ScheduleAssignmentsPage';
import { ROLES } from './utils/constants';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route element={<ProtectedRoute roles={[ROLES.ADVISOR]} />}>
            <Route path="/advising-students" element={<AdvisingStudentsPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={[ROLES.COORDINATOR]} />}>
            <Route path="/schedule-assignments" element={<ScheduleAssignmentsPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
