import { useState } from 'react';
import { TextField, Typography } from '@mui/material';
import { decideMandatoryRemoval } from '../../api/mandatoryRemovals';
import { getErrorMessage } from '../../api/http';
import { getFieldErrors } from '../../utils/formErrors';
import { FormDialog, useNotify } from '../../ui';

export const NOTE_MAX = 500;
const NOTE_MISSING = 'Write a response note for the advisor';

// What each decision does, said before it is sent (AGENTS.md rule 6, UI_GUIDE recipe 4.4).
const COPY = {
  approved: {
    title: 'Approve this removal',
    submit: 'Approve',
    explain: (r) =>
      `${r.courseCode} is taken out of the mandatory courses of ${r.student.fullName} and out of their schedule for ` +
      `${r.term?.label ?? 'this term'}, if it is not processed yet. If the student is already reviewing that schedule, ` +
      'their open slot-change requests for the course are closed and they are told. This cannot be undone.',
    helper: 'The advisor sees this note with the approval.',
    done: (r) => `Removal approved. ${r.courseCode} is no longer mandatory for ${r.student.fullName}.`,
  },
  rejected: {
    title: 'Reject this removal',
    submit: 'Reject',
    explain: (r) => `${r.courseCode} stays mandatory for ${r.student.fullName}. This cannot be undone.`,
    helper: 'Say why, so the advisor knows what to do next.',
    done: (r) => `Removal rejected. ${r.courseCode} stays mandatory.`,
  },
};

// REQ-069: the Coordinator approves or rejects one mandatory-course removal request with a response note.
// `decision` is 'approved' or 'rejected' while open, null when closed. `onDecided(updated)` gets the decided request;
// `onConflict()` runs when someone else decided it first (409), so the page can reload it.
export default function MandatoryRemovalDecisionDialog({ request, decision, onClose, onDecided, onConflict }) {
  const notify = useNotify();
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const copy = COPY[decision] ?? COPY.approved;

  const reset = () => {
    setNote('');
    setNoteError('');
    setFormError('');
  };
  const close = () => {
    if (saving) return;
    reset();
    onClose();
  };

  const submit = async () => {
    const text = note.trim();
    if (!text) {
      setNoteError(NOTE_MISSING);
      return;
    }
    setSaving(true);
    setNoteError('');
    setFormError('');
    try {
      const updated = await decideMandatoryRemoval(request.id, { decision, note: text });
      notify.success(copy.done(updated));
      reset();
      onDecided(updated);
    } catch (err) {
      if (err?.response?.status === 409) {
        // someone else decided it first: close and show where it stands now
        notify.error(getErrorMessage(err));
        reset();
        onConflict();
        return;
      }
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
      title={copy.title}
      submitLabel={copy.submit}
      loading={saving}
      error={formError}
      onClose={close}
      onSubmit={submit}
    >
      <Typography variant="body2" color="text.secondary">
        {copy.explain(request)}
      </Typography>
      <TextField
        label="Response note"
        required
        multiline
        minRows={3}
        autoFocus
        value={note}
        onChange={(event) => {
          setNote(event.target.value);
          if (noteError) setNoteError('');
        }}
        error={Boolean(noteError)}
        helperText={noteError || `${copy.helper} ${note.length}/${NOTE_MAX}`}
        slotProps={{ htmlInput: { maxLength: NOTE_MAX } }}
      />
    </FormDialog>
  );
}
