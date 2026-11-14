import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { Stack } from '@mui/material';
import { useParams } from 'react-router-dom';
import { getErrorMessage } from '../../api/http';
import { getSlotChangeReview } from '../../api/slotChangeReviews';
import { ROLE_LABELS, SLOT_TYPE_LABELS } from '../../utils/constants';
import {
  DataTable,
  DetailsList,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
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

// REQ-046: staff open a request selected from their authorized search or filter results.
export default function SlotChangeReviewDetailsPage() {
  const { id } = useParams();
  // Bumped by Try again so the same request is fetched again after an error.
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState({ key: '', request: null, error: '' });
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

  if (loading) return <LoadingState />;
  if (result.error) {
    return <ErrorState message={result.error} onRetry={() => setVersion((current) => current + 1)} />;
  }
  if (!request) return null;

  const response = request.response ?? {};
  const historyColumns = [
    { key: 'status', header: 'Status', render: (entry) => <StatusChip status={entry.status} /> },
    { key: 'at', header: 'When', render: (entry) => formatDate(entry.at) },
    { key: 'note', header: 'Note', render: (entry) => entry.note || '-' },
  ];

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
