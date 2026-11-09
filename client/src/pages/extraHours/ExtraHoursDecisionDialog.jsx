import { useState } from 'react';
import { TextField, Typography } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { decideExtraHoursRequest } from '../../api/extraHours';
import { getFieldErrors } from '../../utils/formErrors';
import { FormDialog, useNotify } from '../../ui';
import { formatEgp } from './formatEgp';

const NOTE_MAX = 500;

const COPY = {
  approved: {
    title: 'Approve this extra-hours request',
    submit: 'Approve',
    done: 'Request approved. The student can now choose how to pay.',
    explain: (cost) =>
      `Approving confirms the eligibility checks and the itemized cost of ${cost}. The student is notified and ` +
      'can then choose how to pay. The extra hours and courses are not added to the schedule until the student settles.',
    helper: 'The student sees this note with the approval.',
  },
  rejected: {
    title: 'Reject this extra-hours request',
    submit: 'Reject',
    done: 'Request rejected. The student was notified.',
    explain: () =>
      'The student is notified with your note. This cannot be undone. The requested hours are released, ' +
      'so the advisor can make a new request.',
    helper: 'Say why, so the student and advisor know what to do next.',
  },
};

// REQ-087: the Coordinator approves or rejects one extra-hours request with a response note.
// Reject uses this FormDialog (UI_GUIDE recipe 4.4: reject asks for a reason) and says it cannot be undone.
// decision is 'approved' or 'rejected' while open, null when closed.
export default function ExtraHoursDecisionDialog({ request, decision, onClose, onDecided }) {
  const notify = useNotify();
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const copy = COPY[decision] ?? COPY.approved;

  const close = () => {
    if (saving) return;
    setNote('');
    setNoteError('');
    setFormError('');
    onClose();
  };

  const submit = async () => {
    const text = note.trim();
    if (!text) {
      setNoteError('Write a response note before you continue.');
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
      await decideExtraHoursRequest(request.id, { decision, note: text });
      notify.success(copy.done);
      setNote('');
      onDecided();
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields.note) setNoteError(fields.note);
      // show the server's reason (for example "requestId must be a valid id"), not only "Validation failed"
      else setFormError(Object.values(fields)[0] ?? getErrorMessage(err));
      notify.error('Could not save the decision. Check the message in the dialog.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={Boolean(decision)}
      title={copy.title}
      submitLabel={copy.submit}
      loading={saving}
      error={formError}
      onClose={close}
      onSubmit={submit}
    >
      <Typography variant="body2" color="text.secondary">
        {copy.explain(formatEgp(request.totalCost))}
      </Typography>
      <TextField
        label="Response note"
        required
        multiline
        minRows={3}
        autoFocus
        value={note}
        onChange={(e) => setNote(e.target.value)}
        error={Boolean(noteError)}
        helperText={noteError || `${copy.helper} ${note.trim().length}/${NOTE_MAX}`}
      />
    </FormDialog>
  );
}
