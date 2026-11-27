import { useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button, Chip, Stack, Typography } from '@mui/material';
import EditCalendarOutlinedIcon from '@mui/icons-material/EditCalendarOutlined';
import dayjs from 'dayjs';
import {
  getAdvisingStudentDetails,
  getAdvisingStudentPreferences,
} from '../../api/advisingStudents';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import RequestExtraHoursDialog from '../extraHours/RequestExtraHoursDialog';
import RequestExitExamDialog from './RequestExitExamDialog';
import StudentHub from '../../components/StudentHub';
import { draftAction } from '../../utils/studentHub';
import {
  DetailsList,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../../ui';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';

// Readable names for the preference types. Keep in sync with PREFERENCE_TYPES in server/src/config/constants.js.
const TYPE_LABELS = {
  preferredDay: 'Preferred day',
  avoidedDay: 'Avoided day',
  desiredDayOff: 'Desired day off',
  preferredTimeRange: 'Preferred time range',
  avoidedTimeRange: 'Avoided time range',
  preferredGroup: 'Preferred group',
};

const formatDate = (value) => dayjs(value).format('D MMM YYYY, HH:mm');

// One preference as a readable sentence, whatever its type
function describeItem(item) {
  const label = TYPE_LABELS[item.type] ?? item.type;
  if (item.startTime && item.endTime) {
    return `${label}: ${item.startTime}–${item.endTime}${item.day ? ` on ${item.day}` : ''}`;
  }
  if (item.groupNumber) {
    const target = [item.courseCode, item.slotType].filter(Boolean).join(' ');
    return `${label}: group ${item.groupNumber}${target ? ` (${target})` : ''}`;
  }
  return `${label}: ${item.day ?? '—'}`;
}

// REQ-053: an advisor opens an advising student from the list to see their advising details.
// REQ-058: the student's latest submitted scheduling preferences, in priority order.
// REQ-059: advising reasons, credit-hour allowance, schedule status and bachelor-project eligibility.
// REQ-083: the student's assigned advisor can request extra credit hours for them.
// UI revamp (student hub): the header answers "what is next for this student?" (status, standing, what the workflow
// waits on, and one main button for the draft), and the tabs hold the schedule, advising summary and academic history
// that used to be separate lookup pages.
export default function AdvisingStudentDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [extraHoursOpen, setExtraHoursOpen] = useState(false); // REQ-083
  const [exitExamOpen, setExitExamOpen] = useState(false); // REQ-108

  // Each result remembers which student it belongs to, so another student's data is never shown by mistake.
  // The preferences load on their own: if they fail, the rest of the page still shows (REQ-058).
  const [result, setResult] = useState({ id: null, student: null, error: '' });
  const [prefsResult, setPrefsResult] = useState({ id: null, prefs: null, error: '' });

  const loadStudent = useCallback(() => {
    getAdvisingStudentDetails(id)
      .then((student) => setResult({ id, student, error: '' }))
      .catch((err) => setResult({ id, student: null, error: getErrorMessage(err) }));
  }, [id]);

  const loadPrefs = useCallback(() => {
    getAdvisingStudentPreferences(id)
      .then((prefs) => setPrefsResult({ id, prefs, error: '' }))
      .catch((err) => setPrefsResult({ id, prefs: null, error: getErrorMessage(err) }));
  }, [id]);

  useEffect(() => {
    loadStudent();
    loadPrefs();
  }, [loadStudent, loadPrefs]);

  if (result.id !== id)
    return (
      <LoadingState
        header={{ meta: 3, actions: 4, tabs: 4 }}
        sections={[
          { kind: 'details', rows: 5 },
          { kind: 'list', rows: 3 },
        ]}
      />
    );
  if (result.error) return <ErrorState message={result.error} onRetry={loadStudent} />;

  const { student } = result;
  const prefsLoading = prefsResult.id !== id;
  const { prefs, error: prefsError } = prefsLoading ? { prefs: null, error: '' } : prefsResult;

  // REQ-083: only the advisor assigned to this student can request extra hours (the server checks it again)
  const myId = user?.id ?? user?._id;
  const advisorId = student.advisor?._id ?? student.advisor?.id;
  const isAssignedAdvisor = Boolean(myId && advisorId && String(advisorId) === String(myId));

  const preferencesSection = (
    <SectionCard icon={TuneOutlinedIcon}
      title="Scheduling preferences"
      description="The latest preferences the student submitted, in priority order."
    >
      {prefsLoading ? (
        <LoadingState variant="list" rows={3} />
      ) : prefsError ? (
        <ErrorState title="Could not load preferences" message={prefsError} onRetry={loadPrefs} />
      ) : !prefs.submitted ? (
        <InlineAlert severity="info">
          This student has not submitted scheduling preferences. They can still receive a schedule.
        </InlineAlert>
      ) : (
        <Stack spacing={1.5}>
          {prefs.term && (
            <Typography variant="body2" color="text.secondary">
              {prefs.term.season} {prefs.term.academicYear}
            </Typography>
          )}
          {prefs.preferences.items.map((item) => (
            <Typography key={item.priority} variant="body2">
              {item.priority}. {describeItem(item)}
            </Typography>
          ))}
          <DetailsList
            items={[
              { label: "Student's note", value: prefs.preferences.note || '—' },
              { label: 'Last updated', value: formatDate(prefs.preferences.lastUpdated) },
            ]}
          />
          <Typography variant="caption" color="text.secondary">
            Preferences are not guaranteed. They cannot override mandatory courses, prerequisites,
            published offerings, capacity, timetable-clash rules, credit-hour limits or approved
            extra-hour rules.
          </Typography>
        </Stack>
      )}
    </SectionCard>
  );

  const trail = [
    { label: 'Advising students', to: '/advising-students' },
    { label: student.user?.fullName ?? 'Details', to: `/advising-students/${id}` },
  ];
  const draft = draftAction(student.workflowStatus, student.studentId);

  const overview = (
    <Stack spacing={3.5}>
      <SectionCard icon={PersonOutlinedIcon} title="Student details">
        <DetailsList
          items={[
            { label: 'Student ID', value: student.studentId },
            { label: 'GUC email', value: student.user?.email },
            { label: 'Major', value: student.major ?? '—' },
            { label: 'Current semester', value: student.currentSemester },
            { label: 'GPA', value: student.gpa },
            { label: 'Completed hours', value: student.completedHours },
            { label: 'Academic standing', value: student.academicStanding },
            {
              label: 'Assigned advisor',
              value: student.advisor
                ? `${student.advisor.fullName} (${student.advisor.email})`
                : 'Unassigned',
            },
            { label: 'Blocking step', value: student.blockingStep ?? '—' },
            { label: 'Last update', value: formatDate(student.lastUpdated) },
          ]}
        />
      </SectionCard>
      {preferencesSection}
    </Stack>
  );

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title={student.user?.fullName}
        description={`${student.studentId} · ${student.major ?? 'No major'} · semester ${student.currentSemester ?? '-'}`}
        meta={
          <>
            <StatusChip status={student.workflowStatus} />
            {student.academicStanding && <StatusChip status={student.academicStanding} />}
            {student.blockingStep && (
              <Chip
                size="small"
                color="warning"
                variant="outlined"
                label={`Waiting on: ${student.blockingStep}`}
              />
            )}
          </>
        }
        actions={
          <>
            {draft && (
              <Button
                variant="contained"
                startIcon={<EditCalendarOutlinedIcon />}
                onClick={() => navigate(draft.to, { state: { label: draft.crumb, trail } })}
              >
                {draft.label}
              </Button>
            )}
            {user?.role === ROLES.ADVISOR && (
              <Button
                variant="outlined"
                onClick={() =>
                  navigate(
                    `/graduation-plans/new?studentId=${encodeURIComponent(student.studentId)}`,
                    // The plan page shows "Advising Students › Details › Graduation plan", and its Back returns to
                    // this page.
                    { state: { label: 'Graduation plan', trail } },
                  )
                }
              >
                Go to graduation plan
              </Button>
            )}
            {/* REQ-060: the bachelor project page checks the student's eligibility */}
            <Button
              variant="outlined"
              onClick={() =>
                navigate(`/bachelor-projects?studentId=${encodeURIComponent(student.studentId)}`, {
                  state: { label: 'Bachelor project', trail },
                })
              }
            >
              Bachelor project
            </Button>
            {user?.role === ROLES.ADVISOR && (
              <Button variant="outlined" onClick={() => setExitExamOpen(true)}>
                Request exit exam
              </Button>
            )}
            {isAssignedAdvisor && (
              <Button variant="outlined" onClick={() => setExtraHoursOpen(true)}>
                Request extra hours
              </Button>
            )}
          </>
        }
      />

      <StudentHub
        student={{ id, studentId: student.studentId, advising: true }}
        overview={overview}
      />

      <RequestExtraHoursDialog
        open={extraHoursOpen}
        studentId={student.studentId}
        onClose={() => setExtraHoursOpen(false)}
        onRequested={() => setExtraHoursOpen(false)}
      />

      <RequestExitExamDialog
        open={exitExamOpen}
        studentId={student.studentId}
        onClose={() => setExitExamOpen(false)}
        onRequested={() => setExitExamOpen(false)}
      />
    </PageContainer>
  );
}
