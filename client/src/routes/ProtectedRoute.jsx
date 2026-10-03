import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import useAuth from '../hooks/useAuth';

// A route guard. Wrap routes with it in App.jsx:
//   <Route element={<ProtectedRoute />}> ... </Route>                                   any logged-in user
//   <Route element={<ProtectedRoute roles={[ROLES.COORDINATOR]} />}> ... </Route>      only these roles
// Not logged in -> /login. Logged in with the wrong role -> home page.
// This only controls what the UI shows. Every API endpoint must still check the role on the server.
export default function ProtectedRoute({ roles }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 8 }}>
        <CircularProgress />
      </Box>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <Outlet />;
}
