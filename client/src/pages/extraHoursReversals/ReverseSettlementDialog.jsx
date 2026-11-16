import { useState } from 'react';
import { Stack, TextField, Typography } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { reverseSettlement } from '../../api/extraHoursReversals';
import { getFieldErrors } from '../../utils/formErrors';
import { FormDialog, useNotify } from '../../ui';
import { formatMoney } from '../myExtraHours/format';

export const REASON_MAX = 500;

// What each reversal does, in the words the dialog and the success message use.
const COPY = {
  refund: {
    title: 'Refund this payment to the wallet',
    submit: 'Refund',
    effect: (amount) =>
      `${amount} goes back to the student's wallet and the payment is marked refunded. It cannot be refunded twice.`,
    done: (amount, removed) => `Refunded ${amount} to the student's wallet.${removedText(removed)}`,
  },
  cancel_charge: {
    title: 'Cancel this deferred charge',
    // never "Cancel ...": it sits next to the dialog's own Cancel button
    submit: 'Remove from installment',
    effect: (amount) =>
      `${amount} is removed from the student's next installment. Nothing is credited to the wallet.`,
    done: (amount, removed) => `Deferred charge of ${amount} cancelled.${removedText(removed)}`,
  },
};

const removedText = (removed) =>
  removed?.length ? ` ${removed.join(', ')} removed from the advising schedule.` : '';

// What happens to the term's advising schedule, said before the reversal.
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

// REQ-102 (UI_GUIDE recipe 4.4: an irreversible decision asks for a reason): the Coordinator or Administrator writes
// why the request was cancelled and confirms the refund or the cancelled charge. The dialog says exactly what happens.
export default function ReverseSettlementDialog({ open, request, onClose, onReversed }) {
  const notify = useNotify();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const copy = COPY[request.action] ?? COPY.refund;
  const amount = formatMoney(request.record?.amount ?? request.totalCost);

  const close = () => {
    if (saving) return;
    setReason('');
    setReasonError('');
    setFormError('');
    onClose();
  };

  const submit = async () => {
    const text = reason.trim();
    if (!text) {
      setReasonError('Write the reason before you continue.');
      return;
    }
    if (text.length > REASON_MAX) {
      setReasonError(`The reason is at most ${REASON_MAX} characters.`);
      return;
    }
    setSaving(true);
    setReasonError('');
    setFormError('');
    try {
      const saved = await reverseSettlement(request.id, text);
      notify.success(copy.done(amount, saved?.removedCourses));
      setReason('');
      onReversed();
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields.reason) setReasonError(fields.reason);
      else setFormError(Object.values(fields)[0] ?? getErrorMessage(err));
      notify.error('Could not complete it. Check the message in the dialog.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      title={copy.title}
      submitLabel={copy.submit}
      loading={saving}
      error={formError}
      onClose={close}
      onSubmit={submit}
    >
      <Stack component="ul" spacing={0.75} sx={{ m: 0, pl: 2.5 }}>
        <Typography component="li" variant="body2">
          {copy.effect(amount)}
        </Typography>
        <Typography component="li" variant="body2">
          The {request.totalHours} extra hours are revoked.
        </Typography>
        <Typography component="li" variant="body2">
          {scheduleText(request.schedule)}
        </Typography>
        <Typography component="li" variant="body2">
          The student sees the reason in their payment history. This cannot be undone.
        </Typography>
      </Stack>
      <TextField
        label="Reason"
        required
        multiline
        minRows={3}
        autoFocus
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={Boolean(reasonError)}
        helperText={
          reasonError ||
          `Why the request was cancelled, for example "Student dropped the course". ${reason.trim().length}/${REASON_MAX}`
        }
      />
    </FormDialog>
  );
}
