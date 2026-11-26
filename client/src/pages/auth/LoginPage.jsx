import { useState } from 'react';
import { Navigate, useLocation, useNavigate, Link as RouterLink } from 'react-router-dom';
import { Box, Button, IconButton, InputAdornment, Link, Stack, TextField, Typography } from '@mui/material';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import useAuth from '../../hooks/useAuth';
import { getErrorMessage } from '../../api/http';
import AuthLayout from '../../layouts/AuthLayout';
import { InlineAlert } from '../../ui';

// REQ-001. There is no sign-up: accounts already exist in the database.
export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState(location.state?.email || ''); // filled in after a password reset
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
    <AuthLayout>
      <Typography variant="h4" component="h1">
        Log in
      </Typography>
      <Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>
        Use your GUC email and password.
      </Typography>
      <Stack spacing={2}>
        {message && <InlineAlert severity="success">{message}</InlineAlert>}
        {error && <InlineAlert severity="error">{error}</InlineAlert>}
      </Stack>
      <Box component="form" onSubmit={handleSubmit} noValidate={false} sx={{ mt: message || error ? 2 : 0 }}>
        <Stack spacing={2.25}>
          <TextField
            label="GUC email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            autoFocus={!location.state?.email}
            placeholder="name@student.guc.edu.eg"
          />
          <TextField
            label="Password"
            type={showPassword ? 'text' : 'password'}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoFocus={Boolean(location.state?.email)}
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
                      edge="end"
                      size="small"
                    >
                      {showPassword ? <VisibilityOffOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
          <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
            <Link component={RouterLink} to="/forgot-password" underline="hover" sx={{ fontSize: 14, fontWeight: 600, color: 'thread.ink' }}>
              Forgot your password?
            </Link>
          </Stack>
          <Button type="submit" variant="contained" size="large" fullWidth loading={submitting}>
            Log in
          </Button>
        </Stack>
      </Box>
    </AuthLayout>
  );
}
