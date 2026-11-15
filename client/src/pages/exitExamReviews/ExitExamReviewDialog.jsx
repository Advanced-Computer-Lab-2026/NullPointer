import { useState } from 'react';
import dayjs from 'dayjs';
import { TextField, Typography } from '@mui/material';
import { friendlyError } from '../../utils/friendlyError';
import { decideExitExamReview } from '../../api/exitExamReviews';
import { DetailsList, FormDialog, useNotify } from '../../ui';

const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

const TITLES = { approved: 'Approve exit exam request', rejected: 'Reject exit exam request' };
const LABELS = { approved: 'Approve', rejected: 'Reject' };
const DONE = {
  approved: 'Exit exam approved.',
  rejected: 'Exit exam rejected. The advisor must place the course in a term.',
};

// What the decision does, said before the Coordinator confirms it. A decision is final.
const consequence = (decision, request) => {
  const course = request?.courseCode ?? 'the course';
  const student = request?.student?.fullName ?? 'the student';
  return decision === 'approved'
    ? `Approving is final. ${course} can then stay out of ${student}'s graduation plan, covered by the exit exam. A student has only one approved exit exam.`
    : `Rejecting is final. The advisor must place ${course} in a term of ${student}'s graduation plan before submitting it.`;
};

// REQ-109: the Coordinator confirms ONE decision (approve or reject) for a pending exit exam request, with a required
// response note. The page opens it from the Approve or Reject button of the row, so the dialog is the confirmation: it
// says what will happen. The server decides every case (an earlier approved exam, a request decided a moment ago) and
// its message is shown; the dialog stays open, so the Coordinator can cancel and reject instead.
// Mount it with `key` set to the request and the decision, so each one starts with an empty note.
export default function ExitExamReviewDialog({ request, decision, onClose, onDecided }) {
  const notify = useNotify();
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Cancel and Escape: both are off while the decision is being sent (FormDialog disables them).
  const close = () => {
    setNote('');
    setNoteError('');
    setFormError('');
    onClose();
  };

  const submit = async () => {
    if (!note.trim()) {
      setNoteError('Write a response note before you continue');
      return;
    }
    setSaving(true);
    setNoteError('');
    setFormError('');
    try {
      await decideExitExamReview(request.id, { decision, responseNote: note.trim() });
      notify.success(DONE[decision]);
      setNote('');
      onDecided();
    } catch (error) {
      const message = friendlyError(error);
      setFormError(message);
      notify.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={Boolean(request && decision)}
      title={TITLES[decision] ?? 'Exit exam request'}
      submitLabel={LABELS[decision] ?? 'Send'}
      loading={saving}
      error={formError}
      onClose={close}
      onSubmit={submit}
    >
      <Typography variant="body2" color="text.secondary">
        {consequence(decision, request)}
      </Typography>
      <DetailsList
        columns={1}
        items={[
          {
            label: 'Student',
            value: `${request?.student?.fullName ?? '-'} (${request?.student?.studentId ?? '-'})`,
          },
          { label: 'Advisor', value: request?.advisor?.fullName ?? '-' },
          { label: 'Course', value: request?.courseCode ?? '-' },
          { label: 'Requested', value: formatDate(request?.createdAt) },
          { label: 'Reason', value: request?.reason ?? '-' },
        ]}
      />
      <TextField
        label="Response note"
        required
        multiline
        minRows={3}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        error={Boolean(noteError)}
        helperText={noteError || 'The advisor sees this note with your decision.'}
      />
    </FormDialog>
  );
}
