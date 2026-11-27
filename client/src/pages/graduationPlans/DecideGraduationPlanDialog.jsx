import { useEffect, useState } from 'react';
import { Box, Button, TextField, Typography } from '@mui/material';
import { friendlyError } from '../../utils/friendlyError';
import { decideGraduationPlan } from '../../api/graduationPlans';
import { getAcademicHistory } from '../../api/academicHistory';
import { DetailsList, EmptyState, FormDialog, InlineAlert, StatusChip, useNotify } from '../../ui';
import PlanTermCards from './PlanTermCards';

const DONE = {
  accepted: 'Graduation plan accepted.',
  rejected: 'Graduation plan rejected. It is back to draft for the advisor.',
};

const TITLES = { accepted: 'Accept graduation plan', rejected: 'Reject graduation plan' };
const LABELS = { accepted: 'Accept', rejected: 'Reject' };

// What the decision does, said before the Coordinator confirms it.
const consequence = (decision, advisorName) =>
  decision === 'accepted'
    ? 'Accepting is final. It confirms the student can finish the remaining courses within one year, and no other plan can be accepted for this student.'
    : `The plan goes back to ${advisorName ?? 'its advisor'} as a private draft, with your note, to correct and submit again.`;

// A plan stores only course codes. The student's academic history (REQ-054) gives each course its name, credit hours,
// prerequisites and status: remaining (not taken, failed, unattended), passed since, or being taken now.
function coursesOfHistory(history) {
  const byCode = new Map();
  for (const c of history.completedCourses ?? []) {
    byCode.set(c.courseCode, { name: c.courseName, creditHours: c.creditHours, status: 'passed' });
  }
  for (const c of history.currentCourses ?? []) {
    byCode.set(c.courseCode, { name: c.courseName, creditHours: c.creditHours, status: 'current' });
  }
  for (const c of history.remainingCourses ?? []) byCode.set(c.code, c);
  return byCode;
}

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

  // The course details of the student, loaded while the dialog is open. Only the answer of the LATEST request is kept
  // (keyed by student and attempt), and state is only set when an answer arrives.
  const [attempt, setAttempt] = useState(0);
  const [courses, setCourses] = useState({ key: null, byCode: new Map(), error: '' });
  const requestKey = open && studentId ? `${studentId}#${attempt}` : null;
  useEffect(() => {
    if (!requestKey) return undefined;
    let ignore = false;
    getAcademicHistory(studentId)
      .then((history) => {
        if (!ignore) setCourses({ key: requestKey, byCode: coursesOfHistory(history), error: '' });
      })
      .catch((error) => {
        if (!ignore)
          setCourses({ key: requestKey, byCode: new Map(), error: friendlyError(error) });
      });
    return () => {
      ignore = true;
    };
  }, [requestKey, studentId]);
  const loadingCourses = Boolean(requestKey) && courses.key !== requestKey;
  const coursesError = courses.key === requestKey ? courses.error : '';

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
      {/* A Box, so the chip keeps its own width instead of stretching across the dialog. */}
      <Box>
        <StatusChip status="submitted" />
      </Box>
      <DetailsList
        columns={2}
        items={[
          { label: 'Student', value: `${studentName ?? '-'} (${studentId ?? '-'})` },
          { label: 'Advisor', value: advisorName ?? '-' },
        ]}
      />
      {coursesError && (
        <InlineAlert
          severity="warning"
          title="Could not load the course details"
          action={
            <Button color="inherit" size="small" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          }
        >
          {coursesError} The course codes of each term are still shown below.
        </InlineAlert>
      )}
      {terms.length === 0 ? (
        <EmptyState title="No terms in this plan" description="This plan has no courses placed." />
      ) : (
        <PlanTermCards
          terms={terms}
          coursesByCode={courses.byCode}
          detail="detailed"
          loading={loadingCourses}
        />
      )}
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
