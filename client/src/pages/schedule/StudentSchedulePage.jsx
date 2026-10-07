import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  InputAdornment,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import PageHeader from '../../components/PageHeader';
import ScheduleHeader from '../../components/ScheduleHeader';
import WeeklyCalendar from '../../components/WeeklyCalendar';
import RegisteredCoursesTable from '../../components/RegisteredCoursesTable';
import { getStudentSchedule } from '../../api/schedules';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { coursesFromDays } from '../../utils/scheduleConstants';

const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/; // same rule as the server, for example 64-10001

function Section({ title, children }) {
  return (
    <Box component="section">
      <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 1.5 }}>
        {title}
      </Typography>
      {children}
    </Box>
  );
}

// REQ-031: advisors, coordinators and administrators view a student's weekly schedule.
// Advisors see advising students' schedules, including drafts. Administrators can only view.
export default function StudentSchedulePage() {
  const { user } = useAuth();
  const [studentId, setStudentId] = useState('');
  const [state, setState] = useState({ loading: false, schedule: null, error: '' });

  const trimmed = studentId.trim();
  const invalid = trimmed !== '' && !STUDENT_ID_PATTERN.test(trimmed);
  const isAdvisor = user.role === ROLES.ADVISOR;

  async function handleSearch(e) {
    e.preventDefault();
    if (!trimmed || invalid) return;
    setState({ loading: true, schedule: null, error: '' });
    try {
      const schedule = await getStudentSchedule(trimmed);
      setState({ loading: false, schedule, error: '' });
    } catch (err) {
      setState({ loading: false, schedule: null, error: getErrorMessage(err) });
    }
  }

  const { loading, schedule, error } = state;
  const registered = schedule ? coursesFromDays(schedule.days) : null;

  return (
    <Stack spacing={4}>
      <PageHeader
        title="Student schedules"
        description={
          isAdvisor
            ? "Look up an advising student's schedule, including drafts you are still preparing."
            : "Look up any student's weekly schedule."
        }
      />

      <Paper
        component="form"
        onSubmit={handleSearch}
        variant="outlined"
        sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3 }}
      >
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ alignItems: 'flex-start' }}
        >
          <TextField
            label="Student ID"
            placeholder="64-10001"
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            error={invalid}
            helperText={invalid ? 'Student IDs look like 64-10001' : 'For example 64-10001'}
            sx={{ width: { xs: '100%', sm: 320 } }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon color="action" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Button
            type="submit"
            variant="contained"
            size="large"
            disabled={!trimmed || invalid || loading}
            sx={{ height: 56, px: 3 }}
          >
            View schedule
          </Button>
        </Stack>
      </Paper>

      {loading && (
        <Box sx={{ py: 6, textAlign: 'center' }}>
          <CircularProgress />
        </Box>
      )}

      {error && <Alert severity="warning">{error}</Alert>}

      {!loading && !error && !schedule && (
        <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
          <PersonSearchOutlinedIcon sx={{ fontSize: 48, color: 'text.disabled' }} />
          <Typography sx={{ mt: 1 }}>Enter a student ID to see their week.</Typography>
        </Box>
      )}

      {schedule && (
        <>
          <ScheduleHeader
            schedule={schedule}
            title={schedule.student.fullName}
            creditHours={registered.totalCreditHours}
            audience="staff"
          />
          {user.role === ROLES.ADMINISTRATOR && (
            <Alert severity="info" variant="outlined">
              You are viewing this schedule read-only.
            </Alert>
          )}
          <Section title="Week">
            <WeeklyCalendar days={schedule.days} />
          </Section>
          <Section title="Registered courses">
            <RegisteredCoursesTable
              courses={registered.courses}
              totalCreditHours={registered.totalCreditHours}
            />
          </Section>
        </>
      )}
    </Stack>
  );
}
