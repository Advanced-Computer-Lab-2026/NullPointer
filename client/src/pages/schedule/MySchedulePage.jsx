import { useEffect, useState } from 'react';
import { Box, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import PageHeader from '../../components/PageHeader';
import ScheduleHeader from '../../components/ScheduleHeader';
import WeeklyCalendar from '../../components/WeeklyCalendar';
import RegisteredCoursesTable from '../../components/RegisteredCoursesTable';
import CourseDetailsDialog from '../../components/CourseDetailsDialog';
import SchedulePdfButtons from '../../components/SchedulePdfButtons';
import { getMyCourses, getMySchedule } from '../../api/schedules';
import { getErrorMessage } from '../../api/http';

function Section({ title, description, children }) {
  return (
    <Box component="section">
      <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
        {title}
      </Typography>
      {description && (
        <Typography variant="body2" color="textSecondary" sx={{ mb: 1.5 }}>
          {description}
        </Typography>
      )}
      {children}
    </Box>
  );
}

// REQ-031, REQ-032, REQ-033: a student's own weekly schedule, registered courses and course details.
// REQ-049: download or print it once it is processed.
export default function MySchedulePage() {
  const [state, setState] = useState({ loading: true, schedule: null, courses: null, error: '' });
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([getMySchedule(), getMyCourses()])
      .then(
        ([schedule, courses]) =>
          active && setState({ loading: false, schedule, courses, error: '' }),
      )
      .catch(
        (err) =>
          active &&
          setState({ loading: false, schedule: null, courses: null, error: getErrorMessage(err) }),
      );
    return () => {
      active = false;
    };
  }, []);

  const { loading, schedule, courses, error } = state;

  if (loading) {
    return (
      <Box sx={{ py: 8, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }
  if (error) {
    return (
      <Stack spacing={3}>
        <PageHeader title="My schedule" />
        <Paper
          variant="outlined"
          sx={{ p: { xs: 3, sm: 5 }, borderRadius: 3, textAlign: 'center', borderStyle: 'dashed' }}
        >
          <EventNoteOutlinedIcon color="disabled" sx={{ fontSize: 48 }} />
          <Typography variant="h6" component="p" sx={{ fontWeight: 700, mt: 1 }}>
            {error}
          </Typography>
          <Typography color="textSecondary" sx={{ maxWidth: 480, mx: 'auto' }}>
            Your weekly schedule appears here as soon as it is shared with you.
          </Typography>
        </Paper>
      </Stack>
    );
  }

  return (
    <Stack spacing={4}>
      <ScheduleHeader
        schedule={schedule}
        title="My schedule"
        creditHours={courses.totalCreditHours}
        actions={<SchedulePdfButtons isFinal={schedule.isFinal} />}
      />

      <Section title="This week">
        <WeeklyCalendar days={schedule.days} />
      </Section>

      <Section
        title="Registered courses"
        description="Select a course to see its lecture, tutorial and lab details."
      >
        <RegisteredCoursesTable
          courses={courses.courses}
          totalCreditHours={courses.totalCreditHours}
          onSelect={setSelected}
        />
      </Section>

      <CourseDetailsDialog key={selected} offeringId={selected} onClose={() => setSelected(null)} />
    </Stack>
  );
}
