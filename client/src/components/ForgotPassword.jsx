import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  IconButton,
  InputAdornment,
  Link,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CheckIcon from '@mui/icons-material/Check';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import MarkEmailReadOutlinedIcon from '@mui/icons-material/MarkEmailReadOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { getErrorMessage } from '../api/http';
import AuthLayout from '../layouts/AuthLayout';
import { InlineAlert, WorkflowStepper } from '../ui';
import { palette } from '../ui/themeVars';

// REQ-002: reset a forgotten password with a one-time code sent to the GUC email. Same frame as the login page.
// UI revamp (PM feedback: make it clearer): one thing per step. 1) the email, 2) the 6-digit code in six boxes
// (typing, pasting and Backspace move between them), 3) the new password with its rules ticked as you type, then a
// clear "done" screen. The server calls are unchanged: forgot-password sends the code, reset-password takes the code
// and the new password together, so a wrong code found at the last step takes you back to the code.
const STEPS = ['Email', 'Code', 'New password'];
const CODE_LENGTH = 6;
const MIN_PASSWORD = 6; // same rule as the server
const RESEND_SECONDS = 30;

// n***@student.guc.edu.eg: the address the code went to, without spelling it out on a shared screen.
const maskEmail = (email) => {
  const [name, domain] = email.split('@');
  if (!domain) return email;
  return `${name.slice(0, 1)}${'•'.repeat(Math.max(2, Math.min(name.length - 1, 6)))}@${domain}`;
};

function CodeBoxes({ value, onChange, error }) {
  const refs = useRef([]);
  const digits = Array.from({ length: CODE_LENGTH }, (_, i) => value[i] ?? '');

  const setAt = (index, digit) => {
    const next = digits.slice();
    next[index] = digit;
    onChange(next.join('').slice(0, CODE_LENGTH));
  };

  const handleChange = (index, raw) => {
    const typed = raw.replace(/\D/g, '');
    if (!typed) return setAt(index, '');
    if (typed.length > 1) {
      // Pasted or autofilled: spread the digits from this box on.
      const next = (digits.slice(0, index).join('') + typed).slice(0, CODE_LENGTH);
      onChange(next);
      refs.current[Math.min(next.length, CODE_LENGTH - 1)]?.focus();
      return undefined;
    }
    setAt(index, typed);
    if (index < CODE_LENGTH - 1) refs.current[index + 1]?.focus();
    return undefined;
  };

  const handleKeyDown = (index, event) => {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      event.preventDefault();
      setAt(index - 1, '');
      refs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowLeft' && index > 0) refs.current[index - 1]?.focus();
    else if (event.key === 'ArrowRight' && index < CODE_LENGTH - 1)
      refs.current[index + 1]?.focus();
  };

  return (
    <Stack direction="row" spacing={1} role="group" aria-label="6-digit code">
      {digits.map((digit, index) => (
        <Box
          key={index}
          component="input"
          ref={(node) => {
            refs.current[index] = node;
          }}
          value={digit}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onFocus={(event) => event.target.select()}
          inputMode="numeric"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          autoFocus={index === 0}
          aria-label={`Digit ${index + 1}`}
          aria-invalid={error || undefined}
          maxLength={CODE_LENGTH}
          sx={(t) => {
            const p = palette(t);
            return {
              flex: 1,
              minWidth: 0,
              height: 56,
              textAlign: 'center',
              fontFamily: t.typography.fontFamilyMono,
              fontSize: 22,
              fontWeight: 700,
              color: 'text.primary',
              bgcolor: 'background.paper',
              border: `1.5px solid ${error ? p.error.main : digit ? p.text.primary : p.divider}`,
              borderRadius: 1.25,
              outline: 'none',
              transition: 'border-color 120ms ease, box-shadow 120ms ease',
              '&:focus': { borderColor: p.primary.main, boxShadow: `0 0 0 3px ${p.action.focus}` },
            };
          }}
        />
      ))}
    </Stack>
  );
}

function Rule({ ok, children }) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
      {ok ? (
        <CheckCircleIcon sx={{ fontSize: 16, color: (t) => palette(t).success.main }} />
      ) : (
        <RadioButtonUncheckedIcon sx={{ fontSize: 16, color: 'text.disabled' }} />
      )}
      <Typography variant="body2" sx={{ color: ok ? 'text.primary' : 'text.secondary' }}>
        {children}
      </Typography>
    </Stack>
  );
}

export default function ForgotPassword() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0); // 0 email, 1 code, 2 new password, 3 done
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [codeError, setCodeError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  // Count down to "Send a new code".
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const sendCode = async () => {
    setError('');
    setBusy(true);
    try {
      await axios.post('/api/auth/forgot-password', { email: email.trim() });
      setCode('');
      setCodeError(false);
      setResendIn(RESEND_SECONDS);
      setStep(1);
    } catch (err) {
      setError(getErrorMessage(err) || 'Could not send the code. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const longEnough = newPassword.length >= MIN_PASSWORD;
  const matches = newPassword !== '' && newPassword === confirmPassword;

  const resetPassword = async (event) => {
    event.preventDefault();
    if (!longEnough || !matches) return;
    setError('');
    setBusy(true);
    try {
      await axios.post('/api/auth/reset-password', { email: email.trim(), otp: code, newPassword });
      setStep(3);
    } catch (err) {
      const message = getErrorMessage(err) || 'Could not reset the password. Try again.';
      // A wrong or expired code is only found now: go back to the code, keep the new password typed.
      if (/otp|code/i.test(message)) {
        setCodeError(true);
        setStep(1);
        setError('That code is wrong or has expired. Check the email, or send a new code.');
      } else setError(message);
    } finally {
      setBusy(false);
    }
  };

  const titles = [
    ['Reset your password', 'Enter your GUC email and we will send you a one-time code.'],
    ['Check your email', `Enter the 6-digit code we sent to ${maskEmail(email.trim())}.`],
    ['Choose a new password', 'Pick something you have not used here before.'],
  ];

  const passwordAdornment = {
    input: {
      endAdornment: (
        <InputAdornment position="end">
          <IconButton
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            onClick={() => setShowPassword((v) => !v)}
            edge="end"
            size="small"
          >
            {showPassword ? (
              <VisibilityOffOutlinedIcon fontSize="small" />
            ) : (
              <VisibilityOutlinedIcon fontSize="small" />
            )}
          </IconButton>
        </InputAdornment>
      ),
    },
  };

  if (step === 3) {
    return (
      <AuthLayout scene="reset">
        <Stack spacing={2.5} sx={{ alignItems: 'flex-start' }}>
          <Box
            sx={(t) => ({
              width: 56,
              height: 56,
              borderRadius: '50%',
              display: 'grid',
              placeItems: 'center',
              bgcolor: palette(t).success.main,
              color: palette(t).success.contrastText,
            })}
          >
            <CheckIcon sx={{ fontSize: 32 }} />
          </Box>
          <Box>
            <Typography variant="h4" component="h1">
              Password changed
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 1 }}>
              You can now log in to Wovn with your new password.
            </Typography>
          </Box>
          <Button
            variant="contained"
            size="large"
            fullWidth
            autoFocus
            onClick={() =>
              navigate('/login', {
                replace: true,
                state: {
                  message: 'Password reset. Log in with your new password.',
                  email: email.trim(),
                },
              })
            }
          >
            Log in
          </Button>
        </Stack>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout scene="reset">
      <Typography variant="h4" component="h1">
        {titles[step][0]}
      </Typography>
      <Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>
        {titles[step][1]}
      </Typography>
      <Box sx={{ mb: 3 }}>
        <WorkflowStepper steps={STEPS} activeStep={step} />
      </Box>
      {error && (
        <InlineAlert severity="error" sx={{ mb: 2 }}>
          {error}
        </InlineAlert>
      )}

      {step === 0 && (
        <Box
          component="form"
          onSubmit={(event) => {
            event.preventDefault();
            sendCode();
          }}
        >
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
      )}

      {step === 1 && (
        <Box
          component="form"
          onSubmit={(event) => {
            event.preventDefault();
            if (code.length !== CODE_LENGTH) return;
            setError('');
            setCodeError(false);
            setStep(2);
          }}
        >
          <Stack spacing={2.25}>
            <Stack
              direction="row"
              spacing={1.25}
              sx={(t) => ({
                alignItems: 'center',
                p: 1.5,
                borderRadius: 1.25,
                border: `1.5px dashed ${palette(t).divider}`,
              })}
            >
              <MarkEmailReadOutlinedIcon color="primary" />
              <Typography variant="body2" color="text.secondary">
                The code may take a minute to arrive. Check your junk folder too.
              </Typography>
            </Stack>
            <CodeBoxes
              value={code}
              onChange={(next) => {
                setCode(next);
                setCodeError(false);
              }}
              error={codeError}
            />
            <Button
              type="submit"
              variant="contained"
              size="large"
              fullWidth
              disabled={code.length !== CODE_LENGTH}
            >
              Continue
            </Button>
            <Stack
              direction="row"
              sx={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}
            >
              <Button
                onClick={() => {
                  setStep(0);
                  setError('');
                  setCode('');
                }}
                disabled={busy}
              >
                Use a different email
              </Button>
              <Button onClick={sendCode} disabled={busy || resendIn > 0}>
                {resendIn > 0 ? `Send a new code in ${resendIn}s` : 'Send a new code'}
              </Button>
            </Stack>
          </Stack>
        </Box>
      )}

      {step === 2 && (
        <Box component="form" onSubmit={resetPassword} noValidate>
          <Stack spacing={2.25}>
            <TextField
              label="New password"
              type={showPassword ? 'text' : 'password'}
              required
              autoFocus
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              slotProps={passwordAdornment}
            />
            <TextField
              label="Confirm new password"
              type={showPassword ? 'text' : 'password'}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
            />
            <Stack spacing={0.75} aria-live="polite">
              <Rule ok={longEnough}>At least {MIN_PASSWORD} characters</Rule>
              <Rule ok={matches}>Both passwords match</Rule>
            </Stack>
            <Button
              type="submit"
              variant="contained"
              size="large"
              fullWidth
              loading={busy}
              disabled={!longEnough || !matches}
            >
              Reset password
            </Button>
            <Button
              onClick={() => {
                setStep(1);
                setError('');
              }}
              disabled={busy}
              sx={{ alignSelf: 'flex-start' }}
            >
              Back to the code
            </Button>
          </Stack>
        </Box>
      )}

      <Link
        component={RouterLink}
        to="/login"
        underline="hover"
        sx={{
          mt: 3,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.75,
          fontSize: 14,
          fontWeight: 600,
          color: 'text.secondary',
        }}
      >
        <ArrowBackIcon sx={{ fontSize: 16 }} />
        Back to log in
      </Link>
    </AuthLayout>
  );
}
