import { Route, Routes } from 'react-router-dom';
import AppLayout from './layouts/AppLayout';
import ProtectedRoute from './routes/ProtectedRoute';
import LoginPage from './pages/auth/LoginPage';
import ForgotPassword from './components/ForgotPassword';
import HomePage from './pages/HomePage';
import CoursesPage from './pages/courses/CoursesPage';
import PreferencesPage from './pages/preferences/PreferencesPage';

import ProfilePage from './pages/profile/ProfilePage';
import NotificationsPage from './pages/notifications/NotificationsPage';
import NotFoundPage from './pages/NotFoundPage';
import TermsPage from './pages/terms/TermsPage';
import AdvisingStudentsPage from './pages/advisingStudents/AdvisingStudentsPage';
import { ROLES } from './utils/constants';

// Combine authenticated feature pages while retaining their separate role guards.
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route element={<ProtectedRoute roles={[ROLES.ADMINISTRATOR]} />}>
            <Route path="/courses" element={<CoursesPage />} />
          </Route>
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route element={<ProtectedRoute roles={[ROLES.ADMINISTRATOR]} />}>
            <Route path="/terms" element={<TermsPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={[ROLES.ADVISOR]} />}>
            <Route path="/advising-students" element={<AdvisingStudentsPage />} />
          </Route>
          {/* REQ-057: advising students only */}
          <Route element={<ProtectedRoute roles={[ROLES.ADVISING_STUDENT]} />}>
            <Route path="/preferences" element={<PreferencesPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}