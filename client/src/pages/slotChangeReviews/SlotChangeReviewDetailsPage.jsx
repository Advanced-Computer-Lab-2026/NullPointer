import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import CheckIcon from '@mui/icons-material/Check';
import EventSeatOutlinedIcon from '@mui/icons-material/EventSeatOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { Stack, Typography } from '@mui/material';
import { useParams } from 'react-router-dom';
import { getErrorMessage } from '../../api/http';
import { getSlotChangeReview } from '../../api/slotChangeReviews';
import { ROLE_LABELS, SLOT_TYPE_LABELS } from '../../utils/constants';
import {
  DataTable,
  DetailsList,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatusChip,
} from '../../ui';

// Formats a request timestamp in the staff request views' local display format.
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

// Formats a persisted offering slot for the request detail.
const slotText = (slot) =>
  slot
    ? [slot.day, slot.startTime + '-' + slot.endTime + ',', slot.room, slot.groupNumber ? '(group ' + slot.groupNumber + ')' : '']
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
  const [result, setResult] = useState({ id: '', request: null, error: '' });

  // Loads the selected request and keeps a result for a different URL from being displayed.
  useEffect(() => {
    let active = true;
    getSlotChangeReview(id)
      .then((request) => {
        if (active) setResult({ id, request, error: '' });
      })
      .catch((error) => {
        if (active) setResult({ id, request: null, error: getErrorMessage(error) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  const loading = result.id !== id;
  const request = loading ? null : result.request;

  if (loading) return <LoadingState />;
  if (result.error) {
    return <ErrorState message={result.error} onRetry={() => setResult({ id: '', request: null, error: '' })} />;
  }
  if (!request) return null;

  const response = request.response ?? {};
  const comparison = request.comparison ?? { currentSlot: null, alternatives: [] };
  const historyColumns = [
    { key: 'status', header: 'Status', render: (entry) => <StatusChip status={entry.status} /> },
    { key: 'at', header: 'When', render: (entry) => formatDate(entry.at) },
    { key: 'note', header: 'Note', render: (entry) => entry.note || '-' },
  ];
  const alternativeColumns = [
    { key: 'groupNumber', header: 'Group', render: (row) => `Group ${row.groupNumber}` },
    { key: 'slot', header: 'When and where', render: (row) => slotText(row) },
    { key: 'remainingSeats', header: 'Seats left', render: (row) => row.remainingSeats ?? '-' },
  ];
  const blockedAlternativeColumns = [
    ...alternativeColumns,
    {
      key: 'reason',
      header: 'Reason',
      render: (row) =>
        [row.hasAvailableSeat ? '' : 'No seats left', row.hasTimetableClash ? `Clashes with ${clashText(row)}` : '']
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
      />
      <Stack spacing={3}>
        <SectionCard title="Request">
          <DetailsList
            columns={2}
            items={[
              {
                label: 'Student',
                value: request.student ? request.student.fullName + ' (' + request.student.studentId + ')' : '-',
              },
              { label: 'Student email', value: request.student?.email },
              { label: 'Assigned advisor', value: request.advisor?.fullName },
              { label: 'Advisor email', value: request.advisor?.email },
              { label: 'Component', value: SLOT_TYPE_LABELS[request.slotType] ?? request.slotType },
              { label: 'Submitted', value: formatDate(request.createdAt) },
              { label: 'Current slot', value: slotText(request.currentSlot) },
              { label: 'Student preference', value: request.preferenceNote || '-' },
            ]}
          />
        </SectionCard>

        <SectionCard title="Response">
          <DetailsList
            columns={2}
            items={[
              { label: 'Response', value: response.note || '-' },
              { label: 'Responded', value: formatDate(response.decidedAt) },
              {
                label: 'Responded by',
                value: response.decidedBy
                  ? response.decidedBy.fullName + ' (' + (ROLE_LABELS[response.decidedBy.role] ?? response.decidedBy.role) + ')'
                  : '-',
              },
              { label: 'Replacement slot', value: slotText(response.replacementSlot) },
            ]}
          />
        </SectionCard>

        <SectionCard
          title="Slot comparison"
          description="Compare the current slot with same-component alternatives before deciding the request."
        >
          <Stack spacing={2.5}>
            <InlineAlert
              severity={availableAlternatives.length ? 'success' : 'warning'}
              title={availableAlternatives.length ? 'Ready-to-use alternatives found' : 'No ready-to-use alternative'}
            >
              {availableAlternatives.length
                ? `${availableAlternatives.length} option${availableAlternatives.length === 1 ? '' : 's'} have seats and no timetable clash.`
                : 'Review the options needing attention before deciding this request.'}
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
                    hint={currentSlot.hasAvailableSeat ? 'Space remains in this group' : 'This group is full'}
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
                  Needs attention
                </Typography>
                <DataTable
                  columns={blockedAlternativeColumns}
                  rows={blockedAlternatives.map((slot) => ({ ...slot, id: slot.slotId }))}
                />
              </Stack>
            )}
          </Stack>
        </SectionCard>

        <SectionCard title="Request history">
          <DataTable
            columns={historyColumns}
            rows={(request.history ?? []).map((entry, index) => ({ ...entry, id: index }))}
            emptyTitle="No request history"
            emptyDescription="The submitted request did not include a recorded history entry."
          />
        </SectionCard>
      </Stack>
    </PageContainer>
  );
}
