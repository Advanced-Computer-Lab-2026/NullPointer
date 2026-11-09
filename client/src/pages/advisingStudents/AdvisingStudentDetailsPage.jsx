import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import dayjs from 'dayjs';
import {
  getAdvisingStudentDetails,
  getAdvisingStudentPreferences,
} from '../../api/advisingStudents';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import RequestExtraHoursDialog from '../extraHours/RequestExtraHoursDialog';

// One label/value line
function Field({ label, value }) {
  return (
    <Stack direction="row" spacing={2}>
      <Typography variant="body2" color="text.secondary" sx={{ width: 180, flexShrink: 0 }}>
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
// REQ-083: the student's assigned advisor can request extra credit hours for them.
export default function AdvisingStudentDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  // Each result remembers which student it belongs to, so another student's data is never shown by mistake.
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
  const myId = user?.id ?? user?._id;
  const advisorId = student?.advisor?._id ?? student?.advisor?.id;
  const isAssignedAdvisor = Boolean(myId && advisorId && String(advisorId) === String(myId));

  // One step back in the browser history = the same search/filter URL the advisor came from.
  // If the page was opened directly (no history), go to the plain list instead.
  const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/advising-students'));

  return (
    <>
      <Button onClick={goBack} sx={{ mb: 2 }}>
        ← Back to advising students
      </Button>

      {loading && <CircularProgress />}
      {error && <Alert severity="error">{error}</Alert>}

      {student && (
        <Paper sx={{ p: 3, maxWidth: 640 }}>
          <Stack
            direction="row"
            spacing={2}
            sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}
          >
            <Typography variant="h5" component="h1">
              {student.user?.fullName}
            </Typography>
            {isAssignedAdvisor && (
              <Button variant="contained" onClick={() => setExtraHoursOpen(true)}>
                Request extra hours
              </Button>
            )}
          </Stack>
          <Stack spacing={1.5}>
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
              value={dayjs(student.lastUpdated).format('YYYY-MM-DD HH:mm')}
            />
          </Stack>
        </Paper>
      )}

      {student && (
        <Paper sx={{ p: 3, maxWidth: 640, mt: 2 }}>
          <Typography variant="h6" component="h2" gutterBottom>
            Scheduling preferences
          </Typography>

          {prefsLoading && <CircularProgress size={24} />}
          {prefsError && <Alert severity="error">{prefsError}</Alert>}

          {!prefsLoading && !prefsError && prefs && !prefs.submitted && (
            <Alert severity="info">
              This student has not submitted scheduling preferences. They can still receive a schedule.
            </Alert>
          )}

          {!prefsLoading && !prefsError && prefs?.submitted && (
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
              {prefs.preferences.note && (
                <Field label="Student's note" value={prefs.preferences.note} />
              )}
              <Field
                label="Last updated"
                value={dayjs(prefs.preferences.lastUpdated).format('YYYY-MM-DD HH:mm')}
              />
              <Typography variant="caption" color="text.secondary">
                Preferences are not guaranteed. They cannot override mandatory courses, prerequisites,
                published offerings, capacity, timetable-clash rules, credit-hour limits or approved
                extra-hour rules.
              </Typography>
            </Stack>
          )}
        </Paper>
      )}

      {student && (
        <RequestExtraHoursDialog
          open={extraHoursOpen}
          studentId={student.studentId}
          onClose={() => setExtraHoursOpen(false)}
          onRequested={() => setExtraHoursOpen(false)}
        />
      )}
    </>
  );
}