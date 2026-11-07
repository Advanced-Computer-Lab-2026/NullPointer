import { useCallback, useEffect, useState } from 'react';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import ScheduleHeader from '../../components/ScheduleHeader';
import WeeklyCalendar from '../../components/WeeklyCalendar';
import RegisteredCoursesTable from '../../components/RegisteredCoursesTable';
import CourseDetailsDialog from '../../components/CourseDetailsDialog';
import SchedulePdfButtons from '../../components/SchedulePdfButtons';
import { getMyCourses, getMySchedule } from '../../api/schedules';
import { getErrorMessage } from '../../api/http';
import { EmptyState, ErrorState, LoadingState, PageContainer, PageHeader, SectionCard } from '../../ui';

const TITLE = 'My schedule';
const DESCRIPTION = 'Your weekly classes, registered courses and the downloads for your final schedule.';

// REQ-031, REQ-032, REQ-033: a student's own weekly schedule, registered courses and course details.
// REQ-049: download or print it once it is processed.
// RECIPE: details page (docs/UI_GUIDE.md 4.2): loading skeleton, error with retry, then header + SectionCards.
export default function MySchedulePage() {
  const [state, setState] = useState({ loading: true, schedule: null, courses: null, error: '', missing: false });
  const [selected, setSelected] = useState(null);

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
        actions={<SchedulePdfButtons isFinal={schedule.isFinal} />}
      />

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
