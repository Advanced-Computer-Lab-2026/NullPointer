import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Stack } from '@mui/material';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import CalendarSyncButton from '../../components/calendar/CalendarSyncButton';
import CalendarSyncDialog from '../../components/calendar/CalendarSyncDialog';
import ScheduleHeader from '../../components/ScheduleHeader';
import WeeklyCalendar from '../../components/WeeklyCalendar';
import RegisteredCoursesTable from '../../components/RegisteredCoursesTable';
import CourseDetailsDialog from '../../components/CourseDetailsDialog';
import SchedulePdfButtons from '../../components/SchedulePdfButtons';
import { getMyCourses, getMySchedule } from '../../api/schedules';
import { getErrorMessage } from '../../api/http';
import { EmptyState, ErrorState, LoadingState, PageContainer, PageHeader, SectionCard, useNotify } from '../../ui';

const TITLE = 'My schedule';
const DESCRIPTION = 'Your weekly classes, registered courses and the downloads for your final schedule.';

// REQ-031, REQ-032, REQ-033: a student's own weekly schedule, registered courses and course details.
// REQ-049: download or print it once it is processed. REQ-116: sync it to Google Calendar.
// RECIPE: details page (docs/UI_GUIDE.md 4.2): loading skeleton, error with retry, then header + SectionCards.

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
  const [state, setState] = useState({ loading: true, schedule: null, courses: null, error: '', missing: false });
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
    if (googleReturn.error === 'access_denied') notify.info('Google access was not given. Nothing was changed.');
    else if (googleReturn.error) notify.error('Google sign-in did not finish. Try connecting again.');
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
        <LoadingState />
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

  return (
    <PageContainer maxWidth="xl">
      <ScheduleHeader
        schedule={schedule}
        title={TITLE}
        creditHours={courses.totalCreditHours}
        actions={
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: 'flex-start' }}>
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

      <SectionCard title="This week" description="Your lectures, tutorials and labs from Saturday to Thursday.">
        <WeeklyCalendar days={schedule.days} />
      </SectionCard>

      <SectionCard
        title="Registered courses"
        description="Select a course to see its lecture, tutorial and lab details."
      >
        <RegisteredCoursesTable
          courses={courses.courses}
          totalCreditHours={courses.totalCreditHours}
          onSelect={setSelected}
        />
      </SectionCard>

      <CourseDetailsDialog key={selected} offeringId={selected} onClose={() => setSelected(null)} />
    </PageContainer>
  );
}
