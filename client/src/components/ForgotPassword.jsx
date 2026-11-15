import { useState } from 'react';
import axios from 'axios';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Box, Button, Link, Stack, TextField, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { getErrorMessage } from '../api/http';
import AuthLayout from '../layouts/AuthLayout';
import { InlineAlert, WorkflowStepper } from '../ui';

const STEPS = ['Your email', 'Code and new password'];

// REQ-002: reset a forgotten password with a one-time code sent to the GUC email. Same frame as the login page.
export default function ForgotPassword() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [step, setStep] = useState(1);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const sendCode = async () => {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const res = await axios.post('/api/auth/forgot-password', { email });
      setMessage(res.data.message || `We sent a 6-digit code to ${email}.`);
      setStep(2);
    } catch (err) {
      setError(getErrorMessage(err) || 'Could not send the code. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = (event) => {
    event.preventDefault();
    sendCode();
  };

  const handleResetPassword = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!/^\d{6}$/.test(otp)) errors.otp = 'Enter the 6-digit code from the email.';
    if (newPassword.length < 6) errors.newPassword = 'Use at least 6 characters.';
    if (confirmPassword !== newPassword) errors.confirmPassword = 'The two passwords do not match.';
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;

    setError('');
    setBusy(true);
    try {
      const res = await axios.post('/api/auth/reset-password', { email, otp, newPassword });
      navigate('/login', {
        replace: true,
        state: { message: res.data.message || 'Password reset successfully. You can now log in.' },
      });
    } catch (err) {
      setError(getErrorMessage(err) || 'Could not reset the password. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <Typography variant="h4" component="h1">
        Reset your password
      </Typography>
      <Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>
        {step === 1
          ? 'Enter your GUC email and we will send you a one-time code.'
          : 'Enter the code from your email and choose a new password.'}
      </Typography>
      <Box sx={{ mb: 3 }}>
        <WorkflowStepper steps={STEPS} activeStep={step - 1} />
      </Box>
      <Stack spacing={2} sx={{ mb: message || error ? 2 : 0 }}>
        {message && <InlineAlert severity="info">{message}</InlineAlert>}
        {error && <InlineAlert severity="error">{error}</InlineAlert>}
      </Stack>

      {step === 1 ? (
        <Box component="form" onSubmit={handleSendOtp}>
          <Stack spacing={2.25}>
            <TextField
              label="GUC email"
              type="email"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              placeholder="name@student.guc.edu.eg"
            />
            <Button type="submit" variant="contained" size="large" fullWidth loading={busy}>
              Send code
            </Button>
          </Stack>
        </Box>
      ) : (
        <Box component="form" onSubmit={handleResetPassword} noValidate>
          <Stack spacing={2.25}>
            <TextField
              label="6-digit code"
              required
              autoFocus
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              error={!!fieldErrors.otp}
              helperText={fieldErrors.otp ?? `Sent to ${email}.`}
              autoComplete="one-time-code"
              slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 6 } }}
              sx={(t) => ({ '& input': { fontFamily: t.typography.fontFamilyMono, letterSpacing: '0.3em' } })}
            />
            <TextField
              label="New password"
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              error={!!fieldErrors.newPassword}
              helperText={fieldErrors.newPassword ?? 'At least 6 characters.'}
              autoComplete="new-password"
            />
            <TextField
              label="Confirm new password"
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              error={!!fieldErrors.confirmPassword}
              helperText={fieldErrors.confirmPassword}
              autoComplete="new-password"
            />
            <Button type="submit" variant="contained" size="large" fullWidth loading={busy}>
              Reset password
            </Button>
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <Button
                onClick={() => {
                  setStep(1);
                  setMessage('');
                  setError('');
                  setOtp('');
                }}
                disabled={busy}
              >
                Use a different email
              </Button>
              <Button onClick={sendCode} disabled={busy}>
                Send a new code
              </Button>
            </Stack>
          </Stack>
        </Box>
      )}

      <Link
        component={RouterLink}
        to="/login"
        underline="hover"
        sx={{ mt: 3, display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: 14, fontWeight: 600, color: 'text.secondary' }}
      >
        <ArrowBackIcon sx={{ fontSize: 16 }} />
        Back to log in
      </Link>
    </AuthLayout>
  );
}
