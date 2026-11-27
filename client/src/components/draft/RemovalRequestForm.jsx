import { useEffect, useRef, useState } from 'react';
import { Box, MenuItem, Stack, TextField } from '@mui/material';
import { requestMandatoryRemoval } from '../../api/mandatoryRemovals';
import { getErrorMessage } from '../../api/http';
import { getFieldErrors } from '../../utils/formErrors';
import { REMOVAL_REASONS } from '../../utils/mandatoryRemoval';
import { FormActions, InlineAlert, SectionCard, useNotify } from '../../ui';
import RemoveCircleOutlineOutlinedIcon from '@mui/icons-material/RemoveCircleOutlineOutlined';

const NOTE_MAX = 500;

// REQ-064: an advisor asks the Coordinator to remove one mandatory course, and says why.
// It opens inline under the course table (no pop-up). Mount it only while a course is chosen
// (`key` = the course code), so every request starts with an empty form.
export default function RemovalRequestForm({ course, studentId, termId, onClose, onSent }) {
  const notify = useNotify();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const top = useRef(null);

  // bring the form into view when it opens under a long table
  useEffect(() => {
    top.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, []);

  const chosen = REMOVAL_REASONS.find((item) => item.value === reason);

  async function handleSubmit(event) {
    event.preventDefault();
    const found = {};
    if (!reason) found.reason = 'Choose a reason';
    if (note.trim().length < 3) found.note = 'Add a short note for the Coordinator';
    setErrors(found);
    if (Object.keys(found).length) return;

    setSending(true);
    try {
      await requestMandatoryRemoval({
        studentId,
        termId,
        courseCode: course.courseCode,
        reason,
        note: note.trim(),
      });
      notify.success(`The request to remove ${course.courseCode} was sent to the Coordinator`);
      onSent();
    } catch (err) {
      setErrors(getFieldErrors(err));
      notify.error(getErrorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <Box ref={top}>
      <SectionCard icon={RemoveCircleOutlineOutlinedIcon}
        title={`Request removal of ${course.courseCode}`}
        description={`${course.courseName} is mandatory for this student. The Coordinator decides whether it can be removed. Until then the student stays in Pending Approval.`}
      >
        <form onSubmit={handleSubmit} noValidate aria-label={`Request removal of ${course.courseCode}`}>
          <Stack spacing={2}>
            {errors._general && <InlineAlert severity="error">{errors._general}</InlineAlert>}
            <TextField
              select
              required
              label="Reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              error={Boolean(errors.reason)}
              helperText={errors.reason ?? chosen?.hint ?? 'Pick the case that applies'}
            >
              {REMOVAL_REASONS.map((item) => (
                <MenuItem key={item.value} value={item.value}>
                  {item.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              required
              multiline
              minRows={3}
              label="Note for the Coordinator"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              error={Boolean(errors.note)}
              helperText={errors.note ?? `${note.length}/${NOTE_MAX}`}
              slotProps={{ htmlInput: { maxLength: NOTE_MAX } }}
            />
          </Stack>
          <FormActions onCancel={onClose} submitLabel="Send request" loading={sending} />
        </form>
      </SectionCard>
    </Box>
  );
}