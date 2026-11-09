import { useContext, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button, CircularProgress, Stack, Typography } from '@mui/material';
import dayjs from 'dayjs';
import {
  getAdvisingStudentDetails,
  getAdvisingStudentPreferences,
} from '../../api/advisingStudents';
import { getErrorMessage } from '../../api/http';
import { AuthContext } from '../../context/AuthContext';
import { InlineAlert, PageContainer, PageHeader, SectionCard } from '../../ui';
import RequestExtraHoursDialog from '../extraHours/RequestExtraHoursDialog';

// One label/value line
function Field({ label, value }) {
  return (
    <Stack direction="row" spacing={2} sx={{ py: 0.75 }}>
      <Typography variant="body2" color="text.secondary" sx={{ width: 180, flexShrink: 0, fontWeight: 500 }}>
        {label}
      </Typography>
      <Typography variant="body2">{value ?? '—'}</Typography>
    </Stack>
  );
}

// Readable names for the preference types. Keep in sync with PREFERENCE_TYPES in server/src/config/constants.js.
const TYPE_LABELS = {
  preferredDay: 'Preferred day',
  avoidedDay: 'Avoided day',
  desiredDayOff: 'Desired day off',
  preferredTimeRange: 'Preferred time range',
  avoidedTimeRange: 'Avoided time range',
  preferredGroup: 'Preferred group',
};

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
// REQ-083: the assigned advisor can request extra credit hours for the student.
export default function AdvisingStudentDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useContext(AuthContext);

  const [result, setResult] = useState({ id: null, student: null, error: '' });
  const [prefsResult, setPrefsResult] = useState({ id: null, data: null, error: '' });

  const [extraHoursOpen, setExtraHoursOpen] = useState(false); // REQ-083

  useEffect(() => {
    let ignore = false;
    getAdvisingStudentDetails(id)
      .then((student) => {
        if (!ignore) setResult({ id, student, error: '' });
      })
      .catch((e) => {
        if (!ignore) setResult({ id, student: null, error: getErrorMessage(e) });
      });
    return () => {
      ignore = true;
    };
  }, [id]);

  useEffect(() => {
    let ignore = false;
    getAdvisingStudentPreferences(id)
      .then((data) => {
        if (!ignore) setPrefsResult({ id, data, error: '' });
      })
      .catch((e) => {
        if (!ignore) setPrefsResult({ id, data: null, error: getErrorMessage(e) });
      });
    return () => {
      ignore = true;
    };
  }, [id]);

  const loading = result.id !== id;
  const student = loading ? null : result.student;
  const error = loading ? '' : result.error;

  const prefsLoading = prefsResult.id !== id;
  const prefs = prefsLoading ? null : prefsResult.data;
  const prefsError = prefsLoading ? '' : prefsResult.error;

  // REQ-083: only the advisor assigned to this student can request extra hours (the server checks it again)
  const isAssignedAdvisor =
    student?.advisor?.email && user?.email && student.advisor.email === user.email;

  // One step back in the browser history = the same search/filter URL the advisor came from.
  // If the page was opened directly (no history), go to the plain list instead.
  const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/advising-students'));

  return (
    <PageContainer maxWidth="md">
      <PageHeader
        title={student?.user?.fullName ?? 'Student Details'}
        description="View student profile, preferences, and manage academic requests."
        actions={
          student && isAssignedAdvisor ? (
            <Button variant="contained" onClick={() => setExtraHoursOpen(true)}>
              Request extra hours
            </Button>
          ) : null
        }
      />

      <Stack direction="row" sx={{ mb: 2, justifyContent: 'space-between', alignItems: 'center' }}>
        <Button onClick={goBack}>← Back to advising students</Button>
      </Stack>

      {loading && <CircularProgress sx={{ display: 'block', mx: 'auto', my: 4 }} />}
      {error && (
        <InlineAlert severity="error" sx={{ mb: 3 }}>
          {error}
        </InlineAlert>
      )}

      {student && (
        <SectionCard title="Student Information" sx={{ mb: 3 }}>
          <Stack spacing={0.5}>
            <Field label="Student ID" value={student.studentId} />
            <Field label="GUC email" value={student.user?.email} />
            <Field label="Major" value={student.major} />
            <Field label="Current semester" value={student.currentSemester} />
            <Field label="GPA" value={student.gpa} />
            <Field label="Completed hours" value={student.completedHours} />
            <Field label="Academic standing" value={student.academicStanding} />
            <Field
              label="Advising reasons"
              value={student.advisingReasons?.length ? student.advisingReasons.join(', ') : null}
            />
            <Field
              label="Assigned advisor"
              value={
                student.advisor
                  ? `${student.advisor.fullName} (${student.advisor.email})`
                  : 'Unassigned'
              }
            />
            <Field label="Workflow status" value={student.workflowStatus} />
            <Field label="Blocking step" value={student.blockingStep} />
            <Field
              label="Last update"
              value={student.lastUpdated ? dayjs(student.lastUpdated).format('YYYY-MM-DD HH:mm') : null}
            />
          </Stack>
        </SectionCard>
      )}

      {student && (
        <SectionCard title="Scheduling Preferences">
          {prefsLoading && <CircularProgress size={24} />}
          {prefsError && <InlineAlert severity="error">{prefsError}</InlineAlert>}

          {!prefsLoading && !prefsError && prefs && !prefs.submitted && (
            <InlineAlert severity="info">
              This student has not submitted scheduling preferences. They can still receive a schedule.
            </InlineAlert>
          )}

          {!prefsLoading && !prefsError && prefs?.submitted && (
            <Stack spacing={1.5}>
              {prefs.term && (
                <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
                  {prefs.term.season} {prefs.term.academicYear}
                </Typography>
              )}
              {prefs.preferences.items.map((item) => (
                <Typography key={item.priority} variant="body2">
                  {item.priority}. {describeItem(item)}
                </Typography>
              ))}
              {prefs.preferences.note && (
                <Field label="Student's note" value={prefs.preferences.note} />
              )}
              <Field
                label="Last updated"
                value={dayjs(prefs.preferences.lastUpdated).format('YYYY-MM-DD HH:mm')}
              />
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                Preferences are not guaranteed. They cannot override mandatory courses, prerequisites,
                published offerings, capacity, timetable-clash rules, credit-hour limits or approved
                extra-hour rules.
              </Typography>
            </Stack>
          )}
        </SectionCard>
      )}

      {student && (
        <RequestExtraHoursDialog
          open={extraHoursOpen}
          studentId={student.studentId}
          onClose={() => setExtraHoursOpen(false)}
          onRequested={() => setExtraHoursOpen(false)}
        />
      )}
    </PageContainer>
  );
}
