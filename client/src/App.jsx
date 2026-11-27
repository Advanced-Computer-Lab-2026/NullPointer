import { Fragment } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import AppLayout from './layouts/AppLayout';
import ProtectedRoute from './routes/ProtectedRoute';
import LoginPage from './pages/auth/LoginPage';
import ForgotPassword from './components/ForgotPassword';
import HomePage from './pages/HomePage';
import CoursesPage from './pages/courses/CoursesPage';
import PreferencesPage from './pages/preferences/PreferencesPage';
import MySchedulePage from './pages/schedule/MySchedulePage';
import StudentSchedulePage from './pages/schedule/StudentSchedulePage';
import CreateDraftPage from './pages/advisingSchedules/CreateDraftPage';
import DraftEditorPage from './pages/advisingSchedules/DraftEditorPage';

import NotFoundPage from './pages/NotFoundPage';
import OfferingsPage from './pages/OfferingsPage';
import ViewOfferingsPage from './pages/ViewOfferingsPage';
import TermsPage from './pages/terms/TermsPage';
import AdvisingStudentsPage from './pages/advisingStudents/AdvisingStudentsPage';
import ScheduleAssignmentsPage from './pages/scheduleAssignments/ScheduleAssignmentsPage';
import ScheduleTemplatesPage from './pages/scheduleTemplates/ScheduleTemplatesPage';
import CreateScheduleTemplatePage from './pages/scheduleTemplates/CreateScheduleTemplatePage';
import EditScheduleTemplatePage from './pages/scheduleTemplates/EditScheduleTemplatePage';
import UserAccountsPage from './pages/users/UserAccountsPage';
import StudentsPage from './pages/students/StudentsPage';
import StudentDetailsPage from './pages/students/StudentDetailsPage';
import { ROLES } from './utils/constants';
import AdvisingStudentDetailsPage from './pages/advisingStudents/AdvisingStudentDetailsPage';
import AcademicHistoryPage from './pages/academicHistory/AcademicHistoryPage';
import AdvisorManagementPage from './pages/advisors/AdvisorManagementPage';
import WalletPage from './pages/wallet/WalletPage';
import { areaRoutes } from './areas';

// Combine authenticated feature pages while retaining their separate role guards.
// Redirects to another path and keeps the query string (?term=...), so old links open the same view.
function RedirectKeepingSearch({ to }) {
  const { search } = useLocation();
  return <Navigate to={`${to}${search}`} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route element={<ProtectedRoute roles={[ROLES.ADMINISTRATOR]} />}>
            <Route path="/offerings" element={<OfferingsPage />} />
            <Route path="/offerings/view" element={<ViewOfferingsPage />} />
            <Route path="/courses" element={<CoursesPage />} />
            <Route path="/terms" element={<TermsPage />} />
            {/* UI revamp: the term views have their own addresses, so breadcrumbs lead back */}
            <Route path="/terms/new" element={<TermsPage />} />
            <Route path="/terms/:id" element={<TermsPage />} />
            <Route path="/terms/:id/edit" element={<TermsPage />} />
          </Route>
          {/* UI revamp: the profile is on Home, notifications open from the bell. The old addresses still work. */}
          <Route path="/profile" element={<Navigate to="/" replace />} />
          <Route path="/notifications" element={<Navigate to="/?notifications=open" replace />} />
          <Route element={<ProtectedRoute roles={[ROLES.ADVISOR]} />}>
            <Route path="/advising-students" element={<AdvisingStudentsPage />} />
            <Route path="/advising-students/:id" element={<AdvisingStudentDetailsPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={[ROLES.ADVISING_STUDENT]} />}>
            <Route path="/wallet" element={<WalletPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={[ROLES.ADMINISTRATOR]} />}>
            <Route path="/users" element={<UserAccountsPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={[ROLES.COORDINATOR, ROLES.ADMINISTRATOR]} />}>
            <Route path="/students" element={<StudentsPage />} />
            <Route path="/students/:id" element={<StudentDetailsPage />} />
          </Route>
          {/* REQ-031, REQ-032, REQ-033: students only */}
          <Route
            element={<ProtectedRoute roles={[ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT]} />}
          >
            <Route path="/my-schedule" element={<MySchedulePage />} />
          </Route>
          {/* REQ-057: advising students only */}
          <Route element={<ProtectedRoute roles={[ROLES.ADVISING_STUDENT]} />}>
            <Route path="/preferences" element={<PreferencesPage />} />
          </Route>
          {/* REQ-031: advisors, coordinators and administrators */}
          <Route
            element={
              <ProtectedRoute roles={[ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR]} />
            }
          >
            <Route path="/student-schedules" element={<StudentSchedulePage />} />
          </Route>
          {/* REQ-062, REQ-074: advisors and coordinators build advising schedules */}
          <Route element={<ProtectedRoute roles={[ROLES.ADVISOR, ROLES.COORDINATOR]} />}>
            <Route path="/advising-schedules" element={<CreateDraftPage />} />
            {/* REQ-074: continue editing a saved draft */}
            <Route path="/advising-schedules/:studentId/draft" element={<DraftEditorPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={[ROLES.COORDINATOR]} />}>
            <Route path="/schedule-assignments" element={<ScheduleAssignmentsPage />} />
            <Route path="/advisor-management" element={<AdvisorManagementPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={[ROLES.COORDINATOR]} />}>
            <Route path="/schedule-templates" element={<ScheduleTemplatesPage />} />
            <Route path="/schedule-templates/new" element={<CreateScheduleTemplatePage />} />
            <Route path="/schedule-templates/:id/edit" element={<EditScheduleTemplatePage />} />
          </Route>
          <Route element={<ProtectedRoute roles={[ROLES.NORMAL_STUDENT]} />}>
            {/* UI revamp: destinations (REQ-034) and the swap request (REQ-035) are one page, Swap groups. */}
            <Route path="/swap-destinations" element={<RedirectKeepingSearch to="/swap-requests/new" />} />
          </Route>
          <Route
            element={
              <ProtectedRoute roles={[ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR]} />
            }
          >
            <Route path="/academic-history" element={<AcademicHistoryPage />} />
            <Route path="/academic-history/:ref" element={<AcademicHistoryPage />} />
          </Route>
          {/* Pages registered by the area files in src/areas/ (Sprint 2). Add yours there, not here. */}
          {areaRoutes.map(({ path, element, roles }) => (
            <Fragment key={path}>
              <Route element={<ProtectedRoute roles={roles} />}>
                <Route path={path} element={element} />
              </Route>
            </Fragment>
          ))}
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}