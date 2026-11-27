import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Chip, Stack, Typography } from '@mui/material';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import CalendarSyncButton from '../../components/calendar/CalendarSyncButton';
import CalendarSyncDialog from '../../components/calendar/CalendarSyncDialog';
import WeeklyCalendar from '../../components/WeeklyCalendar';
import CourseDetailsDialog from '../../components/CourseDetailsDialog';
import SchedulePdfButtons from '../../components/SchedulePdfButtons';
import { getMyCourses, getMySchedule } from '../../api/schedules';
import { getErrorMessage } from '../../api/http';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';
import { SCHEDULE_STATUSES } from '../../utils/scheduleConstants';

const TITLE = 'My schedule';
const DESCRIPTION =
  'Your weekly classes. Select a class or a course to see its lecture, tutorial and lab details.';

// REQ-031, REQ-032, REQ-033: a student's own weekly schedule, registered courses and course details.
// REQ-049: download or print it once it is processed. REQ-116: sync it to Google Calendar.
// UI revamp (PM feedback week): the page is the timetable. The summary card and the Registered courses table are gone;
// what they had to show moved into it: the status, group and total credit hours are header chips, every class opens
// its course (REQ-033), and the course strip under the week lists every registered course with its credit hours
// (REQ-032, also courses that have no weekly class and so no cell).

// One chip per registered course: "CSEN 701 · 4 CH". Opens the course details.
function CourseStrip({ courses, totalCreditHours, onSelect }) {
  return (
    <Box component="section" aria-label="Registered courses">
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography
          component="h2"
          sx={{
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'text.secondary',
            mr: 0.5,
          }}
        >
          Registered courses · {totalCreditHours} credit hours
        </Typography>
        {courses.map((course) => (
          <Chip
            key={course.offeringId}
            variant="outlined"
            onClick={() => onSelect(course.offeringId)}
            aria-label={`${course.code} ${course.name}, ${course.creditHours} credit hours. Open details`}
            label={
              <Box
                component="span"
                sx={{ display: 'inline-flex', gap: 0.75, alignItems: 'baseline' }}
              >
                <Box
                  component="span"
                  sx={(t) => ({ fontFamily: t.typography.fontFamilyMono, fontWeight: 700 })}
                >
                  {course.code}
                </Box>
                <Box component="span" sx={{ color: 'text.secondary' }}>
                  {course.creditHours} CH
                </Box>
              </Box>
            }
          />
        ))}
      </Stack>
    </Box>
  );
}

// Google sends the student back here after signing in: ?code=...&state=... on success, ?error=... when cancelled.
function readGoogleReturn(params) {
  const state = params.get('state');
  if (!state) return null;
  if (params.get('error')) return { error: params.get('error') };
  const code = params.get('code');
  return code ? { code, state } : null;
}

export default function MySchedulePage() {
  const notify = useNotify();
  const [searchParams, setSearchParams] = useSearchParams();
  const [state, setState] = useState({
    loading: true,
    schedule: null,
    courses: null,
    error: '',
    missing: false,
  });
  const [selected, setSelected] = useState(null);
  const [googleReturn] = useState(() => readGoogleReturn(searchParams));
  const [calendar, setCalendar] = useState(() =>
    googleReturn?.code ? { open: true, callback: googleReturn } : { open: false, callback: null },
  );
  const handledReturn = useRef(false);

  // Take Google's answer out of the address bar once, so a reload or the Back button never sends the code again.
  useEffect(() => {
    if (!googleReturn || handledReturn.current) return;
    handledReturn.current = true;
    setSearchParams({}, { replace: true });
    if (googleReturn.error === 'access_denied')
      notify.info('Google access was not given. Nothing was changed.');
    else if (googleReturn.error)
      notify.error('Google sign-in did not finish. Try connecting again.');
  }, [googleReturn, notify, setSearchParams]);

  // Fetches the schedule and courses; isActive() is false once the page has closed.
  const fetchAll = useCallback((isActive = () => true) => {
    Promise.all([getMySchedule(), getMyCourses()])
      .then(([schedule, courses]) => {
        if (isActive()) setState({ loading: false, schedule, courses, error: '', missing: false });
      })
      .catch((err) => {
        if (!isActive()) return;
        setState({
          loading: false,
          schedule: null,
          courses: null,
          error: getErrorMessage(err),
          // 404 = no schedule shared with the student yet: expected, not a failure.
          missing: err?.response?.status === 404,
        });
      });
  }, []);

  useEffect(() => {
    let active = true;
    fetchAll(() => active);
    return () => {
      active = false;
    };
  }, [fetchAll]);

  const retry = () => {
    setState((s) => ({ ...s, loading: true, error: '', missing: false }));
    fetchAll();
  };

  const { loading, schedule, courses, error, missing } = state;

  if (loading) {
    return (
      <PageContainer maxWidth="xl">
        <LoadingState
          header={{ meta: 3, actions: 3 }}
          sections={[{ kind: 'timetable', title: false }]}
        />
      </PageContainer>
    );
  }

  if (error) {
    return (
      <PageContainer maxWidth="xl">
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <SectionCard>
          {missing ? (
            <EmptyState
              icon={EventNoteOutlinedIcon}
              title={error}
              description="Your weekly schedule appears here as soon as it is shared with you."
            />
          ) : (
            <ErrorState title="Could not load your schedule" message={error} onRetry={retry} />
          )}
        </SectionCard>
      </PageContainer>
    );
  }

  const status = SCHEDULE_STATUSES[schedule.status];
  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title={TITLE}
        description={status?.student || DESCRIPTION}
        meta={
          <>
            <StatusChip status={schedule.status} label={status?.label} />
            {schedule.groupNumber && (
              <Chip size="small" variant="outlined" label={`Group ${schedule.groupNumber}`} />
            )}
            <Chip
              size="small"
              variant="outlined"
              label={`${courses.totalCreditHours} credit hours`}
            />
            {schedule.term && (
              <Chip
                size="small"
                variant="outlined"
                label={`${schedule.term.season} ${schedule.term.academicYear}`}
              />
            )}
          </>
        }
        actions={
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{ alignItems: 'flex-start' }}
          >
            <CalendarSyncButton
              isFinal={schedule.isFinal}
              onClick={() => setCalendar({ open: true, callback: null })}
            />
            <SchedulePdfButtons isFinal={schedule.isFinal} />
          </Stack>
        }
      />

      {calendar.open && (
        <CalendarSyncDialog
          callback={calendar.callback}
          onClose={() => setCalendar({ open: false, callback: null })}
        />
      )}

      <WeeklyCalendar
        days={schedule.days}
        onSessionClick={(session) => setSelected(session.offeringId)}
      />

      <CourseStrip
        courses={courses.courses}
        totalCreditHours={courses.totalCreditHours}
        onSelect={setSelected}
      />

      <CourseDetailsDialog key={selected} offeringId={selected} onClose={() => setSelected(null)} />
    </PageContainer>
  );
}
