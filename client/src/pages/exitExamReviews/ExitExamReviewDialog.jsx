import { useState } from 'react';
import dayjs from 'dayjs';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from '@mui/material';
import { friendlyError } from '../../utils/friendlyError';
import { decideExitExamReview } from '../../api/exitExamReviews';
import { DetailsList, InlineAlert, StatusChip, useNotify } from '../../ui';

const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

const DONE = {
  approved: 'Exit exam approved.',
  rejected: 'Exit exam rejected. The advisor must place the course in a term.',
};

// REQ-109: the Coordinator reads one exit exam request and approves or rejects it with a required response note.
// A pending request opens with the note field and the Approve and Reject buttons; a decided request opens read-only with
// the decision, the note, who decided and when. The server decides every case (an earlier approved exam, a request that
// was decided a moment ago) and its message is shown: the dialog stays open, so a request that cannot be approved can
// still be rejected. Mount it with `key={request.id}` so each request starts with an empty note.
export default function ExitExamReviewDialog({ request, onClose, onDecided }) {
  const notify = useNotify();
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(null); // 'approved' | 'rejected' while a decision is being sent

  // Cancel, Close and Escape: all off while a decision is being sent (the button is disabled, the dialog ignores close).
  const close = () => {
    setNote('');
    setNoteError('');
    setFormError('');
    onClose();
  };

  const decide = async (decision) => {
    if (!note.trim()) {
      setNoteError('Write a response note before you continue');
      return;
    }
    setSaving(decision);
    setNoteError('');
    setFormError('');
    try {
      await decideExitExamReview(request.id, { decision, responseNote: note.trim() });
      notify.success(DONE[decision]);
      setNote('');
      onDecided();
    } catch (error) {
      setFormError(friendlyError(error));
    } finally {
      setSaving(null);
    }
  };

  const pending = request?.status === 'pending';
  const items = request
    ? [
        {
          label: 'Student',
          value: `${request.student?.fullName ?? '-'} (${request.student?.studentId ?? '-'})`,
        },
        { label: 'Advisor', value: request.advisor?.fullName ?? '-' },
        { label: 'Course', value: request.courseCode },
        { label: 'Requested', value: formatDate(request.createdAt) },
        { label: 'Reason', value: request.reason },
        ...(pending
          ? []
          : [
              { label: 'Response note', value: request.responseNote || '-' },
              { label: 'Decided by', value: request.decidedBy?.fullName ?? '-' },
              { label: 'Decided', value: formatDate(request.decidedAt) },
            ]),
      ]
    : [];

  return (
    <Dialog open={Boolean(request)} onClose={saving ? undefined : close} maxWidth="sm" fullWidth>
      <DialogTitle>{pending ? 'Review exit exam request' : 'Exit exam request'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {formError && <InlineAlert severity="error">{formError}</InlineAlert>}
          {request && <StatusChip status={request.status} />}
          <DetailsList columns={1} items={items} />
          {pending && (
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
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={close} disabled={Boolean(saving)}>
          {pending ? 'Cancel' : 'Close'}
        </Button>
        {pending && (
          <>
            <Button
              variant="outlined"
              color="error"
              loading={saving === 'rejected'}
              disabled={Boolean(saving)}
              onClick={() => decide('rejected')}
            >
              Reject
            </Button>
            <Button
              variant="contained"
              loading={saving === 'approved'}
              disabled={Boolean(saving)}
              onClick={() => decide('approved')}
            >
              Approve
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
