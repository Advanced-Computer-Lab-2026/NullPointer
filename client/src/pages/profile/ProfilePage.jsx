import { useEffect, useState } from 'react';
import { Alert, Box, Chip, CircularProgress, Divider, Paper, Typography } from '@mui/material';
import { getMyProfile } from '../../api/profile';
import { getErrorMessage } from '../../api/http';
import { ROLE_LABELS } from '../../utils/constants';

const gridSx = { display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 3 };

function Field({ label, children }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body1" component="div">
        {children ?? '—'}
      </Typography>
    </Box>
  );
}

// REQ-004: every user sees only their own profile (the server uses the login token, not an id).
export default function ProfilePage() {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getMyProfile()
      .then(setProfile)
      .catch((e) => setError(getErrorMessage(e)))
      .finally(() => setLoading(false));
  }, []);

  const student = profile?.student;

  return (
    <>
      <Typography variant="h5" component="h1" gutterBottom>
        My Profile
      </Typography>

      {loading && <CircularProgress />}
      {error && <Alert severity="error">{error}</Alert>}

      {profile && (
        <Paper sx={{ p: 3, maxWidth: 800 }}>
          <Box sx={gridSx}>
            <Field label="Full name">{profile.fullName}</Field>
            <Field label="GUC email">{profile.email}</Field>
            <Field label="Role">
              <Chip
                label={ROLE_LABELS[profile.role] ?? profile.role}
                size="small"
                color="primary"
              />
            </Field>
          </Box>

          {student && (
            <>
              <Divider sx={{ my: 3 }} />
              <Box sx={gridSx}>
                <Field label="Student ID">{student.studentId}</Field>
                <Field label="Student type">
                  {student.studentType === 'advising' ? 'Advising Student' : 'Normal Student'}
                </Field>
                <Field label="Major">{student.major}</Field>
                <Field label="Current semester">{student.currentSemester}</Field>
                <Field label="Academic standing">{student.academicStanding}</Field>
                {student.studentType === 'advising' && (
                  <Field label="Assigned advisor">
                    {student.advisor
                      ? `${student.advisor.fullName} (${student.advisor.email})`
                      : 'Not assigned yet'}
                  </Field>
                )}
                <Field label="Schedule status">{student.scheduleStatus}</Field>
              </Box>
            </>
          )}
        </Paper>
      )}
    </>
  );
}
