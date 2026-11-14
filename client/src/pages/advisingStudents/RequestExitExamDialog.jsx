import { useState } from 'react';
import { MenuItem, Stack, TextField, Typography } from '@mui/material';
import { friendlyError } from '../../utils/friendlyError';
import { getAcademicHistory } from '../../api/academicHistory';
import { requestExitExam } from '../../api/graduationPlans';
import { EmptyState, ErrorState, FormDialog, LoadingState, useNotify } from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';

// REQ-108: the advisor asks for an exit exam for ONE of the student's remaining failed courses, with a reason. The
// failed courses come from the same academic history the graduation plan page uses. The Coordinator decides (REQ-109);
// the server checks every rule (the course, an approved exam, an earlier pending request) and its message is shown.
export default function RequestExitExamDialog({ open, studentId, onClose, onRequested }) {
  const notify = useNotify();
  const [courseCode, setCourseCode] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const history = useRemoteData(
    () => (open ? getAcademicHistory(studentId) : null),
    open ? `history-${studentId}` : 'closed',
  );

  const failedCourses = (history.data?.remainingCourses ?? []).filter(
    (course) => course.status === 'failed',
  );
  const studentName = history.data?.student?.fullName;

  const reset = () => {
    setCourseCode('');
    setReason('');
    setFormError('');
    setFieldErrors({});
  };

  const close = () => {
    if (saving) return;
    reset();
    onClose();
  };

  const submit = async () => {
    const errors = {};
    if (!courseCode) errors.courseCode = 'Choose the course for the exit exam';
    if (!reason.trim()) errors.reason = 'Write the reason for the exit exam';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    setFormError('');
    try {
      const request = await requestExitExam(studentId, courseCode, reason.trim());
      notify.success(
        `Exit exam requested for ${request.courseCode}. It is pending until the Coordinator decides.`,
      );
      reset();
      onRequested?.(request);
    } catch (error) {
      setFormError(friendlyError(error));
    } finally {
      setSaving(false);
    }
  };

  const ready = !history.loading && !history.error && history.data;

  return (
    <FormDialog
      open={open}
      title="Request an exit exam"
      submitLabel="Send request"
      loading={saving}
      error={formError}
      onClose={close}
      onSubmit={submit}
    >
      {history.loading && <LoadingState />}
      {history.error && <ErrorState message={history.error} onRetry={history.reload} />}
      {ready && failedCourses.length === 0 && (
        <EmptyState
          title="No failed courses"
          description={`${studentName ?? 'This student'} has no remaining failed course, so there is nothing to request an exit exam for.`}
        />
      )}
      {ready && failedCourses.length > 0 && (
        <Stack spacing={2.5}>
          <Typography variant="body2" color="text.secondary">
            Choose one failed course of {studentName ?? 'the student'} and say why an exit exam is
            needed. The Coordinator decides.
          </Typography>
          <TextField
            select
            required
            label="Failed course"
            value={courseCode}
            onChange={(event) => setCourseCode(event.target.value)}
            error={Boolean(fieldErrors.courseCode)}
            helperText={fieldErrors.courseCode}
          >
            {failedCourses.map((course) => (
              <MenuItem key={course.code} value={course.code}>
                {course.code} {course.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            required
            multiline
            minRows={3}
            label="Reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            error={Boolean(fieldErrors.reason)}
            helperText={
              fieldErrors.reason ??
              'For example: failed the course once; the exit exam is the last step.'
            }
          />
        </Stack>
      )}
    </FormDialog>
  );
}
