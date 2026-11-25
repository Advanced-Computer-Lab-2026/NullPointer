import { useState } from 'react';
import { Stack, TextField, Typography } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { approveCancellation, rejectCancellation } from '../../api/extraHoursReversals';
import { getFieldErrors } from '../../utils/formErrors';
import { FormDialog, useNotify } from '../../ui';
import { formatMoney } from '../myExtraHours/format';

export const NOTE_MAX = 500;

const removedText = (removed) =>
  removed?.length ? ` ${removed.join(', ')} removed from the advising schedule.` : '';

// What happens to the term's advising schedule, said before approving.
function scheduleText(schedule) {
  if (!schedule)
    return 'The student has no advising schedule for this term, so no schedule changes.';
  if (schedule.applied) {
    return 'The advising schedule is already processed, so it is left as it is. Only the extra hours are revoked.';
  }
  if (!schedule.courses.length) {
    return 'None of these courses is in the advising schedule yet, so the schedule does not change.';
  }
  return `${schedule.courses.join(', ')} will be removed from the advising schedule, which is not processed yet.`;
}

// The money part of approving, by what it does.
const MONEY = {
  refund: (amount) =>
    `${amount} goes back to the student's wallet and the payment is marked refunded. It cannot be refunded twice.`,
  cancel_charge: (amount) =>
    `${amount} is removed from the student's next installment. Nothing is credited to the wallet.`,
};

// REQ-102 (UI_GUIDE recipe 4.4): approving says exactly what happens and takes an optional note; rejecting requires
// the note, so the student knows why. `decision` is 'approve' or 'reject' while open, null when closed.
export default function CancellationDecisionDialog({ decision, request, onClose, onDecided }) {
  const notify = useNotify();
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const approving = decision === 'approve';
  const amount = formatMoney(request.record?.amount ?? request.request?.totalCost);

  const close = () => {
    if (saving) return;
    setNote('');
    setNoteError('');
    setFormError('');
    onClose();
  };

  const submit = async () => {
    const text = note.trim();
    if (!approving && !text) {
      setNoteError('Write why the cancellation is rejected.');
      return;
    }
    if (text.length > NOTE_MAX) {
      setNoteError(`The note is at most ${NOTE_MAX} characters.`);
      return;
    }
    setSaving(true);
    setNoteError('');
    setFormError('');
    try {
      if (approving) {
        const saved = await approveCancellation(request.id, text || undefined);
        notify.success(
          (request.action === 'refund'
            ? `Approved. ${amount} was refunded to the student's wallet.`
            : `Approved. The deferred charge of ${amount} was removed.`) +
            removedText(saved?.removedCourses),
        );
      } else {
        await rejectCancellation(request.id, text);
        notify.success('Rejected. The student was told why.');
      }
      setNote('');
      onDecided();
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields.note) setNoteError(fields.note);
      else setFormError(Object.values(fields)[0] ?? getErrorMessage(err));
      notify.error('Could not save the decision. Check the message in the dialog.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={Boolean(decision)}
      title={approving ? 'Approve this cancellation' : 'Reject this cancellation'}
      submitLabel={approving ? 'Approve' : 'Reject'}
      loading={saving}
      error={formError}
      onClose={close}
      onSubmit={submit}
    >
      {approving ? (
        <Stack component="ul" spacing={0.75} sx={{ m: 0, pl: 2.5 }}>
          <Typography component="li" variant="body2">
            {MONEY[request.action]?.(amount)}
          </Typography>
          <Typography component="li" variant="body2">
            The {request.request?.totalHours} extra hours are revoked.
          </Typography>
          <Typography component="li" variant="body2">
            {scheduleText(request.schedule)}
          </Typography>
          <Typography component="li" variant="body2">
            The student is notified. This cannot be undone.
          </Typography>
        </Stack>
      ) : (
        <Typography variant="body2" color="text.secondary">
          The payment or deferred charge stays as it is. The student is notified with your note and
          can ask again.
        </Typography>
      )}
      <TextField
        label={approving ? 'Note for the student (optional)' : 'Note for the student'}
        required={!approving}
        multiline
        minRows={3}
        autoFocus
        value={note}
        onChange={(e) => setNote(e.target.value)}
        error={Boolean(noteError)}
        helperText={
          noteError ||
          `${approving ? 'Shown to the student with the result.' : 'Say why, so the student knows what to do next.'} ${note.trim().length}/${NOTE_MAX}`
        }
      />
    </FormDialog>
  );
}
