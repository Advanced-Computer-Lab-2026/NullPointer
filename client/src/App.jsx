import { Route, Routes } from 'react-router-dom';
import AppLayout from './layouts/AppLayout';
import ProtectedRoute from './routes/ProtectedRoute';
import LoginPage from './pages/auth/LoginPage';
<<<<<<< HEAD
import ForgotPassword from './components/ForgotPassword';
import HomePage from './pages/HomePage';
import NotFoundPage from './pages/NotFoundPage';

=======
import HomePage from './pages/HomePage';
import NotFoundPage from './pages/NotFoundPage';

// Add your feature's pages inside the <AppLayout> route below, for example:
//   <Route path="/courses" element={<CoursesPage />} />
// Pages only some roles may open go inside their own guard:
//   <Route element={<ProtectedRoute roles={[ROLES.COORDINATOR]} />}>
//     <Route path="/students" element={<StudentsPage />} />
//   </Route>
// Also add a sidebar link in layouts/navItems.js.
>>>>>>> origin/dev
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
<<<<<<< HEAD
      <Route path="/forgot-password" element={<ForgotPassword />} />
=======
>>>>>>> origin/dev
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}