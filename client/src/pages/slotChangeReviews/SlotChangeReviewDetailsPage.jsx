import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { Button, Stack } from '@mui/material';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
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
  const navigate = useNavigate();
  const location = useLocation();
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

  // Returns to the exact search or filter result URL when this page was opened from the list.
  const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/slot-change-reviews'));
  const loading = result.id !== id;
  const request = loading ? null : result.request;

  if (loading) return <LoadingState />;
  if (result.error) {
    return <ErrorState message={result.error} onRetry={() => setResult({ id: '', request: null, error: '' })} />;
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
        actions={<Button onClick={goBack}>Back to requests</Button>}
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
