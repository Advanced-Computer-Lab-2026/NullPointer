import { useState } from 'react';
import { Navigate, useLocation, useNavigate, Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Button, Container, Paper, TextField, Typography } from '@mui/material';
import useAuth from '../../hooks/useAuth';
import { getErrorMessage } from '../../api/http';

// REQ-001. There is no sign-up: accounts already exist in the database.
export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [message] = useState(location.state?.message || '');
  const [submitting, setSubmitting] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email, password);
      navigate(location.state?.from?.pathname || '/', { replace: true });
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Container maxWidth="xs" sx={{ pt: 10 }}>
      <Paper sx={{ p: 4 }}>
        <Typography variant="h5" component="h1" gutterBottom>
          University Scheduling System
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          Log in with your GUC email and password.
        </Typography>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        {message && (
          <Alert severity="success" sx={{ mb: 2 }}>
            {message}
          </Alert>
        )}
        <Box component="form" onSubmit={handleSubmit}>
          <TextField
            label="GUC email"
            type="email"
            fullWidth
            required
            margin="normal"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
          />
          <TextField
            label="Password"
            type="password"
            fullWidth
            required
            margin="normal"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
          <Button type="submit" variant="contained" fullWidth disabled={submitting} sx={{ mt: 2 }}>
            {submitting ? 'Logging in...' : 'Log in'}
          </Button>
          <Box sx={{ mt: 2, textAlign: 'center' }}>
            <RouterLink to="/forgot-password" style={{ color: '#1976d2', textDecoration: 'none' }}>
              Forgot your password?
            </RouterLink>
          </Box>
        </Box>
      </Paper>
    </Container>
  );
}
