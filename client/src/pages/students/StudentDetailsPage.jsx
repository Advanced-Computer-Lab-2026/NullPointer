import { useEffect, useState } from 'react';
import { Link as RouterLink, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import HistoryIcon from '@mui/icons-material/History';
import dayjs from 'dayjs';
import { getStudent } from '../../api/students';
import { getErrorMessage } from '../../api/http';
import { ROLES, ROLE_LABELS } from '../../utils/constants';

const formatDate = (value) => (value ? dayjs(value).format('YYYY-MM-DD HH:mm') : null);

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

// REQ-009: a coordinator or administrator opens a student from the Students list to see their details.
export default function StudentDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  // The result remembers which student it belongs to, so a different student's data is never shown by mistake.
  const [result, setResult] = useState({ id: null, student: null, error: '' });

  useEffect(() => {
    let ignore = false;
    getStudent(id)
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

  const loading = result.id !== id;
  const student = loading ? null : result.student;
  const error = loading ? '' : result.error;

  // One step back in the browser history = the same search/filter URL the user came from.
  // If the page was opened directly (no history), go to the plain list instead.
  const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/students'));

  return (
    <>
      <Button onClick={goBack} sx={{ mb: 2 }}>
        ← Back to students
      </Button>

      {loading && <CircularProgress />}
      {error && <Alert severity="error">{error}</Alert>}

      {student && (
        <Paper sx={{ p: 3, maxWidth: 640 }}>
          <Typography variant="h5" component="h1" gutterBottom>
            {student.fullName}
          </Typography>
          <Stack spacing={1.5}>
            <Field label="Student ID" value={student.studentId} />
            <Field label="GUC email" value={student.email} />
            <Field label="Student type" value={ROLE_LABELS[student.studentType]} />
            <Field label="Faculty" value={student.faculty} />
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
            <Field label="Group number" value={student.groupNumber} />
            <Field label="Workflow status" value={student.workflowStatus} />
            <Field label="Blocking step" value={student.blockingStep} />
            <Field label="Account" value={student.isActive ? 'Active' : 'Inactive'} />
            <Field label="Created" value={formatDate(student.createdAt)} />
            <Field label="Last update" value={formatDate(student.lastUpdated)} />
          </Stack>
          {/* REQ-123: from an advising student's details, open that student's processing and reopening history */}
          {student.studentType === ROLES.ADVISING_STUDENT && (
            <Button
              component={RouterLink}
              to={`/schedule-activity?student=${encodeURIComponent(id)}`}
              variant="outlined"
              startIcon={<HistoryIcon />}
              sx={{ mt: 3 }}
            >
              View schedule history
            </Button>
          )}
        </Paper>
      )}
    </>
  );
}
