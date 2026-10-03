import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import WeeklyCalendar from '../../components/WeeklyCalendar';
import ScheduleHeader from '../../components/ScheduleHeader';
import { getStudentSchedule } from '../../api/schedules';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';

const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/; // same rule as the server, for example 64-10001

// REQ-031: advisors, coordinators and administrators view a student's weekly schedule.
// Advisors see advising students' schedules, including drafts. Administrators can only view.
export default function StudentSchedulePage() {
  const { user } = useAuth();
  const [studentId, setStudentId] = useState('');
  const [state, setState] = useState({ loading: false, schedule: null, error: '' });

  const trimmed = studentId.trim();
  const invalid = trimmed !== '' && !STUDENT_ID_PATTERN.test(trimmed);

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

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
          Student schedules
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {user.role === ROLES.ADVISOR
            ? "Enter an advising student's ID to view their schedule, including drafts."
            : "Enter a student's ID to view their weekly schedule."}
        </Typography>
      </Box>

      <Paper component="form" onSubmit={handleSearch} variant="outlined" sx={{ p: 2 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          <TextField
            size="small"
            label="Student ID"
            placeholder="64-10001"
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            error={invalid}
            helperText={invalid ? 'Student ID must look like 64-10001' : ' '}
            sx={{ width: { sm: 260 } }}
          />
          <Box>
            <Button
              type="submit"
              variant="contained"
              startIcon={<SearchIcon />}
              disabled={!trimmed || invalid || loading}
            >
              View schedule
            </Button>
          </Box>
        </Stack>
      </Paper>

      {loading && (
        <Box sx={{ py: 6, textAlign: 'center' }}>
          <CircularProgress />
        </Box>
      )}
      {error && <Alert severity="info">{error}</Alert>}
      {schedule && (
        <Box>
          <ScheduleHeader schedule={schedule} title={`Schedule of ${schedule.student.fullName}`} />
          {schedule.status === 'Draft' && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              This schedule is a draft. The student cannot see it yet.
            </Alert>
          )}
          {user.role === ROLES.ADMINISTRATOR && (
            <Alert severity="info" sx={{ mb: 2 }}>
              Read-only view.
            </Alert>
          )}
          <WeeklyCalendar days={schedule.days} />
        </Box>
      )}
    </Stack>
  );
}