import { Route, Routes } from 'react-router-dom';
import AppLayout from './layouts/AppLayout';
import ProtectedRoute from './routes/ProtectedRoute';
import LoginPage from './pages/auth/LoginPage';
import ForgotPassword from './components/ForgotPassword';
import HomePage from './pages/HomePage';
import CoursesPage from './pages/courses/CoursesPage';
import ProfilePage from './pages/profile/ProfilePage';
import NotificationsPage from './pages/notifications/NotificationsPage';
import NotFoundPage from './pages/NotFoundPage';
import TermsPage from './pages/terms/TermsPage';
import AdvisingStudentsPage from './pages/advisingStudents/AdvisingStudentsPage';
import ScheduleTemplatesPage from './pages/scheduleTemplates/ScheduleTemplatesPage';
import CreateScheduleTemplatePage from './pages/scheduleTemplates/CreateScheduleTemplatePage';
import EditScheduleTemplatePage from './pages/scheduleTemplates/EditScheduleTemplatePage';
import AddAdvisor from './components/AddAdvisor';
import RemoveAdvisor from './components/RemoveAdvisor';
import AdvisorAssignmentPanel from './components/AdvisorAssignmentPanel';
import { ROLES } from './utils/constants';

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
          <Route element={<ProtectedRoute roles={[ROLES.COORDINATOR]} />}>
            <Route path="/schedule-templates" element={<ScheduleTemplatesPage />} />
            <Route path="/schedule-templates/new" element={<CreateScheduleTemplatePage />} />
            <Route path="/schedule-templates/:id/edit" element={<EditScheduleTemplatePage />} />
          </Route>
          <Route element={<ProtectedRoute roles={[ROLES.COORDINATOR, ROLES.ADMINISTRATOR]} />}>
            <Route path="/add-advisor" element={<AddAdvisor />} />
            <Route path="/remove-advisor" element={<RemoveAdvisor />} />
            <Route path="/assign-advisor" element={<AdvisorAssignmentPanel />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
