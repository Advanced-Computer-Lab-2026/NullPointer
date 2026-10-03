import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import WeeklyCalendar from '../../components/WeeklyCalendar';
import ScheduleHeader from '../../components/ScheduleHeader';
import CourseDetailsDialog from '../../components/CourseDetailsDialog';
import SchedulePdfButtons from '../../components/SchedulePdfButtons';
import { getMyCourses, getMySchedule } from '../../api/schedules';
import { getErrorMessage } from '../../api/http';
import { SESSION_COLORS, SLOT_TYPE_LABELS } from '../../utils/scheduleConstants';

// REQ-032: registered courses, credit hours of each and the total. Selecting a course opens REQ-033.
function RegisteredCourses({ data, onSelect }) {
  const { courses, courseCount, totalCreditHours } = data;
  return (
    <Box>
      <Typography variant="h6" component="h2" sx={{ fontWeight: 600 }}>
        Registered courses
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        {courseCount} course{courseCount === 1 ? '' : 's'}. Select a course to see its lecture,
        tutorial and lab details.
      </Typography>
      <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Code</TableCell>
              <TableCell>Course</TableCell>
              <TableCell>Components</TableCell>
              <TableCell align="right">Credit hours</TableCell>
              <TableCell padding="checkbox" />
            </TableRow>
          </TableHead>
          <TableBody>
            {courses.map((c) => (
              <TableRow
                key={c.offeringId}
                hover
                tabIndex={0}
                sx={{ cursor: 'pointer' }}
                onClick={() => onSelect(c.offeringId)}
                onKeyDown={(e) => e.key === 'Enter' && onSelect(c.offeringId)}
              >
                <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{c.code}</TableCell>
                <TableCell>{c.name}</TableCell>
                <TableCell>
                  <Stack direction="row" spacing={0.5}>
                    {c.components.map((type) => (
                      <Chip
                        key={type}
                        label={SLOT_TYPE_LABELS[type] ?? type}
                        size="small"
                        sx={{
                          bgcolor: SESSION_COLORS[type]?.bg,
                          borderLeft: `3px solid ${SESSION_COLORS[type]?.border}`,
                        }}
                      />
                    ))}
                  </Stack>
                </TableCell>
                <TableCell align="right">{c.creditHours}</TableCell>
                <TableCell padding="checkbox">
                  <ChevronRightIcon color="action" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell
                colSpan={3}
                sx={{ fontWeight: 700, fontSize: '0.95rem', color: 'text.primary' }}
              >
                Total credit hours
              </TableCell>
              <TableCell
                align="right"
                sx={{ fontWeight: 700, fontSize: '0.95rem', color: 'text.primary' }}
              >
                {totalCreditHours}
              </TableCell>
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      </Paper>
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
      <>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600, mb: 2 }}>
          My schedule
        </Typography>
        <Alert severity="info">{error}</Alert>
      </>
    );
  }

  return (
    <Stack spacing={3}>
      <Box>
        <ScheduleHeader
          schedule={schedule}
          title="My schedule"
          actions={<SchedulePdfButtons isFinal={schedule.isFinal} />}
        />
        {schedule.status === 'Ready for Student Review' && (
          <Alert severity="info">
            Your advisor has prepared this schedule for your review. It becomes final once it is
            processed.
          </Alert>
        )}
      </Box>
      <WeeklyCalendar days={schedule.days} />
      <RegisteredCourses data={courses} onSelect={setSelected} />
      <CourseDetailsDialog key={selected} offeringId={selected} onClose={() => setSelected(null)} />
    </Stack>
  );
}