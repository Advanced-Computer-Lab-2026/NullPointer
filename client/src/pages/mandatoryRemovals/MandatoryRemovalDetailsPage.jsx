import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Stack, TextField } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import dayjs from 'dayjs';
import { decideMandatoryRemoval, getMandatoryRemoval } from '../../api/mandatoryRemovals';
import { getErrorMessage } from '../../api/http';
import { getFieldErrors } from '../../utils/formErrors';
import { reasonLabel } from '../../utils/mandatoryRemoval';
import {
  DataTable,
  DetailsList,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';

const NOTE_MAX = 500;
const NOTE_MISSING = 'Write a response note for the advisor';
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY HH:mm') : '-');
const ACTION_LABELS = { requested: 'Requested', approved: 'Approved', rejected: 'Rejected' };
const ROLE_LABELS = { advisor: 'Advisor', coordinator: 'Coordinator' };
const SITTING_LABELS = {
  regular: 'regular sitting',
  first_makeup: 'first makeup',
  second_makeup: 'second makeup',
};

// What the Coordinator is told before confirming: what the decision does.
const consequence = (request, decision) =>
  decision === 'approved'
    ? `${request.courseCode} will be removed from the mandatory courses of ${request.student.fullName} and from their draft schedule, if it is not processed yet.`
    : `${request.courseCode} stays mandatory for ${request.student.fullName}.`;

// The course in the student's record: failed or unattended, and which sitting it is on.
function courseInRecord(checks) {
  if (checks.courseReason === 'failed') {
    return `Failed (${SITTING_LABELS[checks.courseSitting] ?? 'sitting unknown'})`;
  }
  if (checks.courseReason === 'unattended') return 'Unattended';
  return 'Not failed or unattended in the record';
}

const historyColumns = [
  { key: 'at', header: 'When', render: (step) => formatDate(step.at) },
  { key: 'action', header: 'Action', render: (step) => ACTION_LABELS[step.action] ?? step.action },
  {
    key: 'by',
    header: 'By',
    render: (step) =>
      step.by ? `${step.by.fullName}${ROLE_LABELS[step.by.role] ? ` (${ROLE_LABELS[step.by.role]})` : ''}` : '-',
  },
  { key: 'note', header: 'Note', render: (step) => step.note || '-' },
];

// REQ-068: the Coordinator opens one removal request (from the list, with its search and filters) and sees its details.
// REQ-069: while it is pending, the Coordinator approves or rejects it with a response note. The confirmation is a step
// on the page itself (no pop-up): the note is written, the decision chosen, then confirmed.
export default function MandatoryRemovalDetailsPage() {
  const { id } = useParams();
  const notify = useNotify();
  // `key` says which request and load the answer belongs to, so the page is loading while it differs
  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [confirming, setConfirming] = useState(null); // 'approved' | 'rejected' | null
  const [saving, setSaving] = useState(false);

  const key = `${id}#${reloadKey}`;
  useEffect(() => {
    let active = true;
    getMandatoryRemoval(id)
      .then((data) => {
        if (active) setResult({ key, data, error: '' });
      })
      .catch((err) => {
        if (active) setResult({ key, data: null, error: getErrorMessage(err) });
      });
    return () => {
      active = false;
    };
  }, [id, key]);

  const answered = result.key === key;
  if (answered && result.error) {
    return <ErrorState message={result.error} onRetry={() => setReloadKey((value) => value + 1)} />;
  }
  const request = result.data;
  if (!request || request.id !== id) return <LoadingState />;

  function ask(decision) {
    if (!note.trim()) {
      setNoteError(NOTE_MISSING);
      return;
    }
    setNoteError('');
    setConfirming(decision);
  }

  async function sendDecision() {
    setSaving(true);
    try {
      const updated = await decideMandatoryRemoval(id, { decision: confirming, note: note.trim() });
      setResult({ key, data: updated, error: '' });
      notify.success(
        confirming === 'approved'
          ? `Removal approved. ${updated.courseCode} is no longer mandatory for ${updated.student.fullName}.`
          : `Removal rejected. ${updated.courseCode} stays mandatory.`,
      );
      setConfirming(null);
      setNote('');
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields.note) setNoteError(fields.note);
      setConfirming(null);
      notify.error(getErrorMessage(err));
      // someone else decided it first: show where it stands now
      if (err?.response?.status === 409) setReloadKey((value) => value + 1);
    } finally {
      setSaving(false);
    }
  }

  const { checks } = request;
  return (
    <PageContainer maxWidth="lg">
      <PageHeader
        title={`Removal of ${request.courseCode}`}
        description={`Requested by ${request.advisor?.fullName ?? 'an advisor'} for ${request.student.fullName}.`}
        meta={<StatusChip status={request.status} />}
      />

      <SectionCard title="Request">
        <Stack spacing={2.5}>
          <DetailsList
            columns={2}
            items={[
              { label: 'Student', value: `${request.student.fullName} (${request.student.studentId})` },
              { label: 'Major and semester', value: [request.student.major, request.student.currentSemester && `semester ${request.student.currentSemester}`].filter(Boolean).join(', ') },
              { label: 'Course', value: request.courseName ? `${request.courseCode} - ${request.courseName}` : request.courseCode },
              { label: 'Term', value: request.term?.label },
              { label: 'Reason', value: reasonLabel(request.reason) },
              { label: 'Requesting advisor', value: request.advisor ? `${request.advisor.fullName} (${request.advisor.email})` : null },
              { label: 'Submitted', value: formatDate(request.createdAt) },
            ]}
          />
          <DetailsList columns={1} items={[{ label: 'Advisor note', value: request.note }]} />
        </Stack>
      </SectionCard>

      <SectionCard
        title="What the student's record shows"
        description="To check the advisor's reason. Every failed course counts, including one already taken out of the mandatory courses."
      >
        <DetailsList
          columns={3}
          items={[
            {
              label: 'Completed hours',
              value: `${checks.completedHours} (a deferral needs more than ${checks.deferralHoursThreshold})`,
            },
            { label: 'Failed courses', value: `${checks.failedCourses} (a second makeup needs one or two)` },
            { label: `${request.courseCode} in the record`, value: courseInRecord(checks) },
          ]}
        />
      </SectionCard>

      {request.canDecide ? (
        <SectionCard title="Decision" description="Approve or reject this request. A response note is required.">
          <Stack spacing={2}>
            <TextField
              label="Response note"
              required
              multiline
              minRows={3}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                if (noteError) setNoteError('');
              }}
              disabled={Boolean(confirming) || saving}
              error={Boolean(noteError)}
              helperText={noteError || `${note.length}/${NOTE_MAX}`}
              slotProps={{ htmlInput: { maxLength: NOTE_MAX } }}
            />
            {confirming ? (
              <>
                <InlineAlert
                  severity={confirming === 'approved' ? 'warning' : 'info'}
                  title={confirming === 'approved' ? 'Approve this removal?' : 'Reject this removal?'}
                >
                  {consequence(request, confirming)}
                </InlineAlert>
                <Stack direction="row" spacing={1}>
                  <Button
                    variant="contained"
                    color={confirming === 'approved' ? 'primary' : 'error'}
                    loading={saving}
                    onClick={sendDecision}
                  >
                    {confirming === 'approved' ? 'Yes, approve' : 'Yes, reject'}
                  </Button>
                  <Button onClick={() => setConfirming(null)} disabled={saving}>
                    Cancel
                  </Button>
                </Stack>
              </>
            ) : (
              <Stack direction="row" spacing={1}>
                <Button variant="contained" startIcon={<CheckIcon />} onClick={() => ask('approved')}>
                  Approve
                </Button>
                <Button color="error" variant="outlined" startIcon={<CloseIcon />} onClick={() => ask('rejected')}>
                  Reject
                </Button>
              </Stack>
            )}
          </Stack>
        </SectionCard>
      ) : (
        <SectionCard title="Decision">
          <DetailsList
            columns={2}
            items={[
              { label: 'Decision', value: <StatusChip status={request.status} /> },
              { label: 'Decided by', value: request.decidedBy?.fullName },
              { label: 'Decided on', value: formatDate(request.decidedAt) },
              { label: 'Response note', value: request.decisionNote },
            ]}
          />
        </SectionCard>
      )}

      <SectionCard title="History" description="Everything that happened to this request, oldest first.">
        <DataTable
          dense
          columns={historyColumns}
          rows={request.history.map((step, index) => ({ ...step, id: `${step.action}-${index}` }))}
          emptyTitle="No history yet"
        />
      </SectionCard>
    </PageContainer>
  );
}
