import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@mui/material';
import { getReversibleRequest } from '../../api/extraHoursReversals';
import {
  DataTable,
  DetailsList,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  methodLabel,
  optionLabel,
  termLabel,
} from '../myExtraHours/format';
import ReverseSettlementDialog from './ReverseSettlementDialog';

const ACTION_BUTTONS = { refund: 'Refund to wallet', cancel_charge: 'Cancel deferred charge' };

const courseColumns = [
  { key: 'courseCode', header: 'Course' },
  { key: 'hours', header: 'Credit hours', align: 'right' },
  { key: 'isRepeat', header: 'Type', render: (c) => (c.isRepeat ? 'Repeated' : 'New') },
  { key: 'subtotal', header: 'Subtotal', align: 'right', render: (c) => formatMoney(c.subtotal) },
];

// The rows of the record that settled the request: a payment or a deferred charge.
function recordItems(record) {
  if (!record) return [{ label: 'Record', value: 'Not found' }];
  const common = [
    { label: 'Status', value: <StatusChip status={record.status} /> },
    { label: 'Settlement option', value: optionLabel(record.option) },
  ];
  if (record.deferredChargeRef) {
    return [
      ...common,
      { label: 'Amount due', value: formatMoney(record.amount) },
      { label: 'Installment', value: record.installment?.label ?? '-' },
      { label: 'Installment due date', value: formatDate(record.installment?.dueDate) },
      { label: 'Deferred-charge reference', value: record.deferredChargeRef },
      { label: 'Deferred on', value: formatDateTime(record.createdAt) },
    ];
  }
  return [
    ...common,
    { label: 'Amount paid', value: formatMoney(record.amount) },
    { label: 'Payment method', value: methodLabel(record.method) },
    { label: 'Transaction reference', value: record.transactionRef ?? '-' },
    { label: 'Paid on', value: formatDateTime(record.paidAt ?? record.createdAt) },
  ];
}

// What a reversal does (or did) to the term's advising schedule.
function scheduleItems(schedule) {
  if (!schedule) return [{ label: 'Advising schedule', value: 'None for this term' }];
  return [
    { label: 'Advising schedule', value: <StatusChip status={schedule.status} /> },
    {
      label: 'Courses of this request in it',
      value: schedule.courses.length ? schedule.courses.join(', ') : 'None',
    },
    {
      label: 'On a refund or cancellation',
      value: schedule.applied
        ? 'Left as it is (already processed); only the extra hours are revoked'
        : 'These courses are removed from the schedule',
    },
  ];
}

// REQ-102 (recipe 4.4, request and decision page): one paid or deferred extra-hours request. The Coordinator or
// Administrator refunds the payment to the student's wallet or cancels the deferred charge, with a reason; afterwards
// the page shows the reversal (who, when, why), which is kept for good.
export default function ReversalDetailsPage() {
  const { id } = useParams();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  // a 404 is not an error to retry: the request is not paid, deferred or reversed (or does not exist)
  const { data, loading, error, reload } = useRemoteData(
    () =>
      getReversibleRequest(id).catch((err) => {
        if (err?.response?.status === 404) return null;
        throw err;
      }),
    id,
  );

  if (error || data === null || data === undefined || (loading && data.id !== id)) {
    let body = <LoadingState />;
    if (error) body = <ErrorState message={error} onRetry={reload} />;
    else if (data === null && !loading) {
      body = (
        <EmptyState
          title="Request not found"
          description="This extra-hours request is not paid, deferred or reversed, or it no longer exists. Go back to the list and pick another one."
          action={
            <Button variant="contained" onClick={() => navigate('/extra-hours-refunds')}>
              Back to extra-hours refunds
            </Button>
          }
        />
      );
    }
    return (
      <PageContainer>
        <PageHeader
          title="Extra-hours request"
          description="Refund a paid charge to the wallet or cancel a deferred one."
        />
        <SectionCard>{body}</SectionCard>
      </PageContainer>
    );
  }

  const reversal = data.record?.reversal;
  const refunded = data.settlement?.status === 'refunded';

  return (
    <PageContainer>
      <PageHeader
        title={`${data.student?.fullName ?? 'Student'} - extra hours`}
        description={`${data.totalHours} extra hours for ${termLabel(data.term)}, ${formatMoney(data.totalCost)}.`}
        meta={<StatusChip status={data.settlement?.status} />}
        actions={
          data.canReverse && (
            <Button variant="contained" color="error" onClick={() => setOpen(true)}>
              {ACTION_BUTTONS[data.action]}
            </Button>
          )
        }
      />

      {reversal && (
        <InlineAlert
          severity="info"
          title={refunded ? 'Refunded to the wallet' : 'Deferred charge cancelled'}
        >
          {`${formatDateTime(reversal.at)}${reversal.by ? ` by ${reversal.by}` : ''}. Reason: ${
            reversal.reason || '-'
          }`}
        </InlineAlert>
      )}

      <SectionCard title="1. Request" description="The approved extra hours and who they are for.">
        <DetailsList
          items={[
            {
              label: 'Student',
              value: `${data.student?.fullName ?? '-'} (${data.student?.studentId ?? '-'})`,
            },
            { label: 'Term', value: termLabel(data.term) },
            { label: 'Extra hours', value: String(data.totalHours ?? '-') },
            { label: 'Total cost', value: formatMoney(data.totalCost) },
            { label: 'Approved on', value: formatDate(data.decidedAt) },
          ]}
        />
      </SectionCard>

      <SectionCard title="2. Courses">
        <DataTable
          columns={courseColumns}
          rows={(data.courses ?? []).map((course) => ({ ...course, id: course.courseCode }))}
          emptyTitle="No courses"
          emptyDescription="This request has no courses."
        />
      </SectionCard>

      <SectionCard
        title={data.record?.deferredChargeRef ? '3. Deferred charge' : '3. Payment'}
        description="The record that settled this request."
      >
        <DetailsList items={recordItems(data.record)} />
      </SectionCard>

      <SectionCard
        title="4. Advising schedule"
        description="Courses of this request that a refund or cancellation removes."
      >
        <DetailsList items={scheduleItems(data.schedule)} />
      </SectionCard>

      {data.canReverse && (
        <ReverseSettlementDialog
          open={open}
          request={data}
          onClose={() => setOpen(false)}
          onReversed={() => {
            setOpen(false);
            reload();
          }}
        />
      )}
    </PageContainer>
  );
}
