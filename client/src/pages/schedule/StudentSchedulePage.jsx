import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, InputAdornment, Stack, TextField } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import StudentScheduleView from '../../components/StudentScheduleView';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { EmptyState, PageContainer, PageHeader, SectionCard } from '../../ui';
import CalendarViewWeekOutlinedIcon from '@mui/icons-material/CalendarViewWeekOutlined';

const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/; // same rule as the server, for example 64-10001

// REQ-031: advisors, coordinators and administrators view a student's weekly schedule.
// Advisors see advising students' schedules, including drafts. Administrators can only view.
// UI revamp: the same view is the Schedule tab of the student hub; this page stays for a quick lookup by ID (page
// search, Ctrl K) and keeps the ID in the URL (?studentId=), so the result survives a refresh.
export default function StudentSchedulePage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const shown = searchParams.get('studentId')?.trim() ?? '';
  const [studentId, setStudentId] = useState(shown);

  const trimmed = studentId.trim();
  const invalid = trimmed !== '' && !STUDENT_ID_PATTERN.test(trimmed);
  const isAdvisor = user.role === ROLES.ADVISOR;

  function handleSearch(e) {
    e.preventDefault();
    if (!trimmed || invalid) return;
    setSearchParams({ studentId: trimmed });
  }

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

      <SectionCard icon={PersonSearchOutlinedIcon} title="Find a student">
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
            startIcon={<PersonSearchOutlinedIcon />}
            sx={{ mt: { sm: 1 } }}
          >
            View schedule
          </Button>
        </Stack>
      </SectionCard>

      {STUDENT_ID_PATTERN.test(shown) ? (
        <SectionCard icon={CalendarViewWeekOutlinedIcon} title="Week">
          <StudentScheduleView key={shown} studentId={shown} />
        </SectionCard>
      ) : (
        <EmptyState
          icon={PersonSearchOutlinedIcon}
          title="No student selected"
          description="Enter a student ID to see their week."
        />
      )}
    </PageContainer>
  );
}
