import { Route, Routes } from 'react-router-dom';
import AppLayout from './layouts/AppLayout';
import ProtectedRoute from './routes/ProtectedRoute';
import LoginPage from './pages/auth/LoginPage';
import HomePage from './pages/HomePage';
import NotFoundPage from './pages/NotFoundPage';
import PreferencesPage from './pages/preferences/PreferencesPage';
import { ROLES } from './utils/constants';

// Add your feature's pages inside the <AppLayout> route below, for example:
//   <Route path="/courses" element={<CoursesPage />} />
// Pages only some roles may open go inside their own guard:
//   <Route element={<ProtectedRoute roles={[ROLES.COORDINATOR]} />}>
//     <Route path="/students" element={<StudentsPage />} />
//   </Route>
// Also add a sidebar link in layouts/navItems.js.
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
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