import { useState } from 'react';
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
import { decideGraduationPlan } from '../../api/graduationPlans';
import { DataTable, DetailsList, InlineAlert, StatusChip, useNotify } from '../../ui';

const DONE = {
  accepted: 'Graduation plan accepted.',
  rejected: 'Graduation plan rejected. It is back to draft for the advisor.',
};

const TITLES = { accepted: 'Accept graduation plan', rejected: 'Reject graduation plan' };

const termColumns = [
  { key: 'order', header: 'Term', width: 90, render: (row) => `Term ${row.order}` },
  { key: 'term', header: 'Season', render: (row) => `${row.season} ${row.semester}` },
  { key: 'courses', header: 'Courses', render: (row) => (row.courseCodes ?? []).join(', ') },
  { key: 'creditHours', header: 'Credit hours', align: 'right' },
];

// REQ-113: the Coordinator reads a submitted graduation plan and accepts or rejects it, with a required response note.
// Reusable: the page that lists or opens the submitted plans (REQ-110 to 112) mounts it for a plan whose status is
// submitted and passes the summary it already has:
//   <DecideGraduationPlanDialog key={plan.id} open={Boolean(plan)} planId={plan.id} studentName={...}
//     studentId={...} advisorName={...} terms={plan.terms} onClose={...} onDecided={refreshTheList} />
// The server decides every case (an accepted plan of the student, a plan decided a moment ago) and its message is shown:
// the dialog stays open and the plan stays submitted, so a plan that cannot be accepted can still be rejected.
// `decision` ('accepted' or 'rejected') is optional: when a page has one button for each decision, it opens the dialog
// for that one decision and only its button is shown. Without it, both Accept and Reject are shown.
export default function DecideGraduationPlanDialog({
  open,
  decision: decisionProp,
  planId,
  studentName,
  studentId,
  advisorName,
  terms = [],
  onClose,
  onDecided,
}) {
  const notify = useNotify();
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(null); // 'accepted' | 'rejected' while a decision is being sent

  // A page that clears `decision` when it closes the dialog would make the dialog show BOTH buttons for a moment while it
  // fades out. Remember the last decision so the closing dialog keeps looking the same.
  const [lastDecision, setLastDecision] = useState(decisionProp);
  if (decisionProp && decisionProp !== lastDecision) setLastDecision(decisionProp);
  const onlyDecision = decisionProp ?? lastDecision;

  // Cancel and Escape: both are off while a decision is being sent (the button is disabled, the dialog ignores close).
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
      const plan = await decideGraduationPlan(planId, { decision, responseNote: note.trim() });
      notify.success(DONE[decision]);
      setNote('');
      onDecided?.(plan);
    } catch (error) {
      setFormError(friendlyError(error));
    } finally {
      setSaving(null);
    }
  };

  const courseCount = terms.reduce((sum, term) => sum + (term.courseCodes?.length ?? 0), 0);
  const creditHours = terms.reduce((sum, term) => sum + (term.creditHours ?? 0), 0);

  return (
    <Dialog open={open} onClose={saving ? undefined : close} maxWidth="md" fullWidth>
      <DialogTitle>{TITLES[onlyDecision] ?? 'Decide graduation plan'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {formError && <InlineAlert severity="error">{formError}</InlineAlert>}
          <StatusChip status="submitted" />
          <DetailsList
            columns={2}
            items={[
              { label: 'Student', value: `${studentName ?? '-'} (${studentId ?? '-'})` },
              { label: 'Advisor', value: advisorName ?? '-' },
              { label: 'Terms', value: terms.length },
              { label: 'Courses', value: courseCount },
              { label: 'Credit hours', value: creditHours },
            ]}
          />
          <DataTable
            columns={termColumns}
            rows={terms}
            getRowId={(row) => row.order}
            dense
            emptyTitle="No terms in this plan"
            emptyDescription="This plan has no courses placed."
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
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={close} disabled={Boolean(saving)}>
          Cancel
        </Button>
        {(!onlyDecision || onlyDecision === 'rejected') && (
          <Button
            variant={onlyDecision ? 'contained' : 'outlined'}
            color="error"
            loading={saving === 'rejected'}
            disabled={Boolean(saving)}
            onClick={() => decide('rejected')}
          >
            Reject
          </Button>
        )}
        {(!onlyDecision || onlyDecision === 'accepted') && (
          <Button
            variant="contained"
            loading={saving === 'accepted'}
            disabled={Boolean(saving)}
            onClick={() => decide('accepted')}
          >
            Accept
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
