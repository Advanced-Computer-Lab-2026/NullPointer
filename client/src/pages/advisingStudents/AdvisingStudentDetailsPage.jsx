import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import dayjs from 'dayjs';
import { getAdvisingStudentDetails } from '../../api/advisingStudents';
import { getErrorMessage } from '../../api/http';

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

// REQ-053: an advisor opens an advising student from the list to see their advising details.
export default function AdvisingStudentDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  // The result remembers which student it belongs to, so a different student's data is never shown by mistake.
  const [result, setResult] = useState({ id: null, student: null, error: '' });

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

  const loading = result.id !== id;
  const student = loading ? null : result.student;
  const error = loading ? '' : result.error;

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
          <Typography variant="h5" component="h1" gutterBottom>
            {student.user?.fullName}
          </Typography>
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
    </>
  );
}