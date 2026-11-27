import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import CheckIcon from '@mui/icons-material/Check';
import EventSeatOutlinedIcon from '@mui/icons-material/EventSeatOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import { useParams } from 'react-router-dom';
import { getErrorMessage } from '../../api/http';
import { decideSlotChangeRequest, getSlotChangeReview } from '../../api/slotChangeReviews';
import { getFieldErrors } from '../../utils/formErrors';
import { ROLE_LABELS, SLOT_TYPE_LABELS } from '../../utils/constants';
import {
  DataTable,
  DetailsList,
  ErrorState,
  FormDialog,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatusChip,
  useNotify,
} from '../../ui';
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import CompareArrowsOutlinedIcon from '@mui/icons-material/CompareArrowsOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import QuestionAnswerOutlinedIcon from '@mui/icons-material/QuestionAnswerOutlined';

const NOTE_MAX = 500;

// Formats a request timestamp in the staff request views' local display format.
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

// Formats a persisted offering slot for the request detail.
const slotText = (slot) =>
  slot
    ? [
        slot.day,
        slot.startTime + '-' + slot.endTime + ',',
        slot.room,
        slot.groupNumber ? '(group ' + slot.groupNumber + ')' : '',
      ]
        .filter(Boolean)
        .join(' ')
    : '-';

// Summarizes the scheduled sessions that overlap a candidate replacement slot.
const clashText = (slot) =>
  slot?.hasTimetableClash
    ? slot.clashesWith.map((session) => `${session.courseCode} ${session.slotType}`).join(', ')
    : 'No clash';

// REQ-046: staff open a request selected from their authorized search or filter results.
export default function SlotChangeReviewDetailsPage() {
  const { id } = useParams();
  const notify = useNotify();
  // Bumped by Try again so the same request is fetched again after an error.
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState({ key: '', request: null, error: '' });
  const [decision, setDecision] = useState(null);
  const [responseNote, setResponseNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [savingDecision, setSavingDecision] = useState(false);
  const requestKey = id + ':' + version;

  // Loads the selected request and keeps a result for a different URL or attempt from being displayed.
  useEffect(() => {
    let active = true;
    const key = id + ':' + version;
    getSlotChangeReview(id)
      .then((request) => {
        if (active) setResult({ key, request, error: '' });
      })
      .catch((error) => {
        if (active) setResult({ key, request: null, error: getErrorMessage(error) });
      });
    return () => {
      active = false;
    };
  }, [id, version]);

  const loading = result.key !== requestKey;
  const request = loading ? null : result.request;

  if (loading)
    return (
      <LoadingState
        header={{ meta: 1, actions: 2 }}
        sections={[
          { kind: 'details', rows: 4 },
          { kind: 'stats', count: 3, title: true },
        ]}
      />
    );
  if (result.error) {
    return (
      <ErrorState message={result.error} onRetry={() => setVersion((current) => current + 1)} />
    );
  }
  if (!request) return null;

  // Closes a decision form and removes any data from the previous staff action.
  const closeDecision = () => {
    if (savingDecision) return;
    setDecision(null);
    setResponseNote('');
    setNoteError('');
    setDecisionError('');
  };

  // Saves a staff decision, then replaces the detail view with the server's revalidated result.
  const saveDecision = async () => {
    const note = responseNote.trim();
    if (note.length > NOTE_MAX) {
      setNoteError(`The response note is at most ${NOTE_MAX} characters.`);
      return;
    }
    setSavingDecision(true);
    setNoteError('');
    setDecisionError('');
    try {
      const updated = await decideSlotChangeRequest(request._id, {
        decision: decision.kind,
        ...(decision.slotId ? { replacementSlotId: decision.slotId } : {}),
        responseNote: note,
      });
      setResult({ key: requestKey, request: updated, error: '' });
      notify.success(
        decision.kind === 'approved'
          ? 'Slot change approved and schedule updated.'
          : 'Slot change rejected.',
      );
      closeDecision();
    } catch (error) {
      const fieldErrors = getFieldErrors(error);
      if (fieldErrors.responseNote) setNoteError(fieldErrors.responseNote);
      else setDecisionError(Object.values(fieldErrors)[0] ?? getErrorMessage(error));
      notify.error('Could not save the decision. Check the message in the dialog.');
    } finally {
      setSavingDecision(false);
    }
  };

  const response = request.response ?? {};
  const comparison = request.comparison ?? { currentSlot: null, alternatives: [] };
  const historyColumns = [
    { key: 'status', header: 'Status', render: (entry) => <StatusChip status={entry.status} /> },
    { key: 'at', header: 'When', render: (entry) => formatDate(entry.at) },
    { key: 'note', header: 'Note', render: (entry) => entry.note || '-' },
  ];
  // Columns shared by both alternative tables; only ready-to-use slots get an approve button.
  const slotColumns = [
    { key: 'groupNumber', header: 'Group', render: (row) => `Group ${row.groupNumber}` },
    { key: 'slot', header: 'When and where', render: (row) => slotText(row) },
    { key: 'remainingSeats', header: 'Seats left', render: (row) => row.remainingSeats ?? '-' },
  ];
  const alternativeColumns = [
    ...slotColumns,
    ...(request.status === 'pending'
      ? [
          {
            key: 'decision',
            header: 'Decision',
            render: (row) => (
              <Button
                variant="contained"
                onClick={() => setDecision({ kind: 'approved', slotId: row.slotId })}
              >
                Approve this slot
              </Button>
            ),
          },
        ]
      : []),
  ];
  const blockedAlternativeColumns = [
    ...slotColumns,
    {
      key: 'reason',
      header: 'Reason',
      render: (row) =>
        [
          row.hasAvailableSeat ? '' : 'No seats left',
          row.hasTimetableClash ? `Clashes with ${clashText(row)}` : '',
        ]
          .filter(Boolean)
          .join('. '),
    },
  ];
  const availableAlternatives = comparison.alternatives.filter(
    (slot) => slot.hasAvailableSeat && !slot.hasTimetableClash,
  );
  const blockedAlternatives = comparison.alternatives.filter(
    (slot) => !slot.hasAvailableSeat || slot.hasTimetableClash,
  );
  const currentSlot = comparison.currentSlot;

  return (
    <PageContainer maxWidth="lg">
      <PageHeader
        title={'Slot-change request: ' + request.courseCode}
        description="Details of the request selected from the staff review results."
        meta={<StatusChip status={request.status} />}
        actions={
          request.status === 'pending' ? (
            <Button
              color="error"
              variant="outlined"
              onClick={() => setDecision({ kind: 'rejected' })}
            >
              Reject request
            </Button>
          ) : null
        }
      />
      <Stack spacing={3}>
        <SectionCard icon={AssignmentOutlinedIcon} title="Request">
          <Box sx={{ '& dt': { fontWeight: 700, fontSize: '0.875rem', color: 'text.primary' } }}>
            <DetailsList
              columns={2}
              items={[
                {
                  label: 'Student',
                  value: request.student
                    ? request.student.fullName + ' (' + request.student.studentId + ')'
                    : '-',
                },
                { label: 'Student email', value: request.student?.email },
                { label: 'Assigned advisor', value: request.advisor?.fullName },
                { label: 'Advisor email', value: request.advisor?.email },
                {
                  label: 'Component',
                  value: SLOT_TYPE_LABELS[request.slotType] ?? request.slotType,
                },
                { label: 'Submitted', value: formatDate(request.createdAt) },
                { label: 'Current slot', value: slotText(request.currentSlot) },
                { label: 'Student preference', value: request.preferenceNote || '-' },
              ]}
            />
          </Box>
        </SectionCard>

        {/* UI revamp: the comparison (REQ-047) comes right after the request, before the response and history, because
            it is what the decision rests on. */}
        <SectionCard icon={CompareArrowsOutlinedIcon}
          title="Slot comparison"
          description="Compare the current slot with same-component alternatives before deciding the request."
        >
          <Stack spacing={2.5}>
            <InlineAlert
              severity={availableAlternatives.length ? 'success' : 'warning'}
              title={
                availableAlternatives.length
                  ? 'Ready-to-use alternatives found'
                  : 'No ready-to-use alternative'
              }
            >
              {availableAlternatives.length
                ? `${availableAlternatives.length} option${availableAlternatives.length === 1 ? ' has' : 's have'} seats and no timetable clash.`
                : 'Every other slot is full or clashes with the timetable. See the unavailable alternatives below.'}
            </InlineAlert>

            {currentSlot && (
              <>
                <Typography variant="subtitle2" color="text.secondary">
                  Current assignment
                </Typography>
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
                  <StatCard
                    label="Current slot"
                    value={`Group ${currentSlot.groupNumber}`}
                    hint={slotText(currentSlot)}
                    icon={EventSeatOutlinedIcon}
                  />
                  <StatCard
                    label="Seats left"
                    value={currentSlot.remainingSeats ?? '-'}
                    hint={
                      currentSlot.hasAvailableSeat
                        ? 'Space remains in this group'
                        : 'This group is full'
                    }
                    icon={EventSeatOutlinedIcon}
                    tone={currentSlot.hasAvailableSeat ? 'success' : 'warning'}
                  />
                  <StatCard
                    label="Timetable"
                    value={currentSlot.hasTimetableClash ? 'Clash' : 'Clear'}
                    hint={clashText(currentSlot)}
                    icon={currentSlot.hasTimetableClash ? WarningAmberOutlinedIcon : CheckIcon}
                    tone={currentSlot.hasTimetableClash ? 'error' : 'success'}
                  />
                </Stack>
              </>
            )}

            <Stack spacing={1}>
              <Typography variant="subtitle2" color="text.secondary">
                Ready to use
              </Typography>
              <DataTable
                columns={alternativeColumns}
                rows={availableAlternatives.map((slot) => ({ ...slot, id: slot.slotId }))}
                emptyTitle="No ready-to-use alternatives"
                emptyDescription="Every other option is full, clashes with the timetable, or both."
              />
            </Stack>

            {blockedAlternatives.length > 0 && (
              <Stack spacing={1}>
                <Typography variant="subtitle2" color="text.secondary">
                  Unavailable alternatives
                </Typography>
                <DataTable
                  columns={blockedAlternativeColumns}
                  rows={blockedAlternatives.map((slot) => ({ ...slot, id: slot.slotId }))}
                />
              </Stack>
            )}
          </Stack>
        </SectionCard>

        <SectionCard icon={QuestionAnswerOutlinedIcon} title="Response">
          <Box sx={{ '& dt': { fontWeight: 700, fontSize: '0.875rem', color: 'text.primary' } }}>
            <DetailsList
              columns={2}
              items={[
                { label: 'Response', value: response.note || '-' },
                { label: 'Responded', value: formatDate(response.decidedAt) },
                {
                  label: 'Responded by',
                  value: response.decidedBy
                    ? response.decidedBy.fullName +
                      ' (' +
                      (ROLE_LABELS[response.decidedBy.role] ?? response.decidedBy.role) +
                      ')'
                    : '-',
                },
                { label: 'Replacement slot', value: slotText(response.replacementSlot) },
              ]}
            />
          </Box>
        </SectionCard>

        <SectionCard icon={HistoryOutlinedIcon} title="Request history">
          <DataTable
            columns={historyColumns}
            rows={(request.history ?? []).map((entry, index) => ({ ...entry, id: index }))}
            emptyTitle="No request history"
            emptyDescription="The submitted request did not include a recorded history entry."
          />
        </SectionCard>
      </Stack>
      <FormDialog
        open={Boolean(decision)}
        title={
          decision?.kind === 'approved' ? 'Approve this slot change' : 'Reject this slot change'
        }
        submitLabel={decision?.kind === 'approved' ? 'Approve slot change' : 'Reject request'}
        loading={savingDecision}
        error={decisionError}
        onClose={closeDecision}
        onSubmit={saveDecision}
      >
        <Typography variant="body2" color="text.secondary">
          {decision?.kind === 'approved'
            ? 'The selected replacement slot will be assigned, its seat count will increase, and the current slot seat count will decrease. The student is notified.'
            : 'The request will be closed without changing the student schedule or any slot capacity. The student is notified.'}
        </Typography>
        <TextField
          label="Response note"
          multiline
          minRows={3}
          autoFocus
          value={responseNote}
          onChange={(event) => setResponseNote(event.target.value)}
          error={Boolean(noteError)}
          helperText={
            noteError ||
            `Optional. The student sees this note. ${responseNote.trim().length}/${NOTE_MAX}`
          }
        />
      </FormDialog>
    </PageContainer>
  );
}
