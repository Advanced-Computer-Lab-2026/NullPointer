import { useState } from 'react';
import { TextField } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { NOTE_MAX_LENGTH, saveMeetingNote } from '../../api/advisorMeetingOutcomes';
import { getFieldErrors } from '../../utils/formErrors';
import { FormDialog, useNotify } from '../../ui';

// Writes, changes or clears the advisor's note of one meeting. Mount it only while open (key = meeting id), so it
// starts from the meeting's current note.
export default function MeetingNoteDialog({ meeting, onClose, onSaved }) {
  const notify = useNotify();
  const [note, setNote] = useState(meeting.note);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await saveMeetingNote(meeting.id, note.trim());
      notify.success(note.trim() ? 'Note saved.' : 'Note cleared.');
      onSaved();
    } catch (err) {
      setError(getFieldErrors(err).note ?? getErrorMessage(err));
      notify.error('Could not save the note. Check the message in the dialog.');
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open
      title={`Note for ${meeting.student.name ?? 'this meeting'}`}
      submitLabel="Save note"
      loading={saving}
      error={error}
      onClose={() => !saving && onClose()}
      onSubmit={save}
    >
      <TextField
        label="Note"
        multiline
        minRows={3}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        slotProps={{ htmlInput: { maxLength: NOTE_MAX_LENGTH } }}
        helperText={`${note.length}/${NOTE_MAX_LENGTH} characters. Only you can see this note.`}
      />
    </FormDialog>
  );
}
