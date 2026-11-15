import { useState } from 'react';
import { TextField, Typography } from '@mui/material';
import { friendlyError } from '../../utils/friendlyError';
import { decideGraduationPlan } from '../../api/graduationPlans';
import { DataTable, DetailsList, FormDialog, StatusChip, useNotify } from '../../ui';

const DONE = {
  accepted: 'Graduation plan accepted.',
  rejected: 'Graduation plan rejected. It is back to draft for the advisor.',
};

const TITLES = { accepted: 'Accept graduation plan', rejected: 'Reject graduation plan' };
const LABELS = { accepted: 'Accept', rejected: 'Reject' };

// What the decision does, said before the Coordinator confirms it.
const consequence = (decision, advisorName) =>
  decision === 'accepted'
    ? "Accepting is final. It confirms the student can finish the remaining courses within one year, and no other plan can be accepted for this student. The plan is checked again on the student's record first."
    : `The plan goes back to ${advisorName ?? 'its advisor'} as a private draft, with your note, to correct and submit again.`;

const termColumns = [
  { key: 'order', header: 'Term', width: 90, render: (row) => `Term ${row.order}` },
  { key: 'term', header: 'Season', render: (row) => `${row.season} ${row.semester}` },
  { key: 'courses', header: 'Courses', render: (row) => (row.courseCodes ?? []).join(', ') },
  { key: 'creditHours', header: 'Credit hours', align: 'right' },
];

// REQ-113: the Coordinator confirms ONE decision (accept or reject) for a submitted graduation plan, with a required
// response note. The page has one button for each decision and passes it in `decision` ('accepted' or 'rejected'); the
// dialog is the confirmation: it shows the plan and says what will happen.
//   <DecideGraduationPlanDialog key={plan.id} open={Boolean(decision)} decision={decision} planId={plan.id}
//     studentName={...} studentId={...} advisorName={...} terms={plan.terms} onClose={...} onDecided={...} />
// The server decides every case (an accepted plan of the student, a plan that no longer fits the student's record, a
// plan decided a moment ago) and its message is shown: the dialog stays open and the plan stays submitted, so the
// Coordinator can cancel and reject instead.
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
  const [saving, setSaving] = useState(false);

  // The page clears `decision` when it closes the dialog. Remember the last one so the closing dialog keeps its title,
  // text and button while it fades out.
  const [lastDecision, setLastDecision] = useState(decisionProp);
  if (decisionProp && decisionProp !== lastDecision) setLastDecision(decisionProp);
  const decision = decisionProp ?? lastDecision;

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
      const plan = await decideGraduationPlan(planId, { decision, responseNote: note.trim() });
      notify.success(DONE[decision]);
      setNote('');
      onDecided?.(plan);
    } catch (error) {
      const message = friendlyError(error);
      setFormError(message);
      notify.error(message);
    } finally {
      setSaving(false);
    }
  };

  const courseCount = terms.reduce((sum, term) => sum + (term.courseCodes?.length ?? 0), 0);
  const creditHours = terms.reduce((sum, term) => sum + (term.creditHours ?? 0), 0);

  return (
    <FormDialog
      open={open}
      title={TITLES[decision] ?? 'Decide graduation plan'}
      submitLabel={LABELS[decision] ?? 'Send'}
      loading={saving}
      error={formError}
      onClose={close}
      onSubmit={submit}
      maxWidth="md"
    >
      <Typography variant="body2" color="text.secondary">
        {consequence(decision, advisorName)}
      </Typography>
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
    </FormDialog>
  );
}
