import { useState } from 'react';
import { Button, InputAdornment, Stack, TextField } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import ScheduleHeader from '../../components/ScheduleHeader';
import WeeklyCalendar from '../../components/WeeklyCalendar';
import RegisteredCoursesTable from '../../components/RegisteredCoursesTable';
import { getStudentSchedule } from '../../api/schedules';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { coursesFromDays } from '../../utils/scheduleConstants';
import {
  EmptyState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
} from '../../ui';

const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/; // same rule as the server, for example 64-10001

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
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Student schedules"
        description={
          isAdvisor
            ? "Look up an advising student's schedule, including drafts you are still preparing."
            : "Look up any student's weekly schedule."
        }
      />

      <SectionCard title="Find a student">
        <Stack
          component="form"
          onSubmit={handleSearch}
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
            disabled={!trimmed || invalid}
            loading={loading}
            startIcon={<PersonSearchOutlinedIcon />}
            sx={{ mt: { sm: 1 } }}
          >
            View schedule
          </Button>
        </Stack>
      </SectionCard>

      {loading && <LoadingState variant="cards" rows={2} />}

      {error && (
        <InlineAlert severity="warning" title="Could not open the schedule">
          {error}
        </InlineAlert>
      )}

      {!loading && !error && !schedule && (
        <EmptyState
          icon={PersonSearchOutlinedIcon}
          title="No student selected"
          description="Enter a student ID to see their week."
        />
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
            <InlineAlert severity="info">You are viewing this schedule read-only.</InlineAlert>
          )}
          <SectionCard title="Week">
            <WeeklyCalendar days={schedule.days} />
          </SectionCard>
          <SectionCard title="Registered courses" flush>
            <RegisteredCoursesTable
              courses={registered.courses}
              totalCreditHours={registered.totalCreditHours}
            />
          </SectionCard>
        </>
      )}
    </PageContainer>
  );
}
