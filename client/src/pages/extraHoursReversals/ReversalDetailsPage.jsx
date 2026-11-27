import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Stack } from '@mui/material';
import { getCancellationRequest } from '../../api/extraHoursReversals';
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
import CancellationDecisionDialog from './CancellationDecisionDialog';
import { CourseCell } from '../../components/CourseCells';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import MoreTimeOutlinedIcon from '@mui/icons-material/MoreTimeOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';

const LIST_PATH = '/extra-hours-refunds';
const APPROVE_LABELS = { refund: 'Approve and refund', cancel_charge: 'Approve and remove charge' };

const courseColumns = [
  { key: 'courseCode', header: 'Course', render: (c) => <CourseCell course={c} /> },
  { key: 'hours', header: 'Credit hours', align: 'right' },
  { key: 'isRepeat', header: 'Type', render: (c) => (c.isRepeat ? 'Repeated' : 'New') },
  { key: 'subtotal', header: 'Subtotal', align: 'right', render: (c) => formatMoney(c.subtotal) },
];

const HISTORY_LABELS = {
  requested: 'Requested by the student',
  approved: 'Approved',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn by the student',
};
const historyColumns = [
  { key: 'at', header: 'When', render: (step) => formatDateTime(step.at) },
  { key: 'action', header: 'What', render: (step) => HISTORY_LABELS[step.action] ?? step.action },
  { key: 'by', header: 'By', render: (step) => step.by ?? '-' },
  { key: 'note', header: 'Note', render: (step) => step.note || '-' },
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

// What approving does (or did) to the term's advising schedule.
function scheduleItems(schedule) {
  if (!schedule) return [{ label: 'Advising schedule', value: 'None for this term' }];
  return [
    { label: 'Advising schedule', value: <StatusChip status={schedule.status} /> },
    {
      label: 'Courses of this request in it',
      value: schedule.courses.length ? schedule.courses.join(', ') : 'None',
    },
    {
      label: 'If approved',
      value: schedule.applied
        ? 'Left as it is (already processed); only the extra hours are revoked'
        : 'These courses are removed from the schedule and give their seats back',
    },
  ];
}

// The alert at the top: where the request stands.
function statusAlert(data) {
  const when = formatDateTime(data.decidedAt);
  const by = data.decidedBy ? ` by ${data.decidedBy}` : '';
  if (data.status === 'approved') {
    const refunded = data.record?.status === 'refunded';
    return {
      severity: 'success',
      title: refunded ? 'Approved: refunded to the wallet' : 'Approved: deferred charge removed',
      text: `${when}${by}.${data.decisionNote ? ` Note: ${data.decisionNote}` : ''}`,
    };
  }
  if (data.status === 'rejected') {
    return {
      severity: 'warning',
      title: 'Rejected',
      text: `${when}${by}. Note: ${data.decisionNote || '-'}`,
    };
  }
  if (data.status === 'withdrawn') {
    return { severity: 'info', title: 'Withdrawn by the student', text: `${when}.` };
  }
  if (!data.canDecide) {
    return {
      severity: 'warning',
      title: 'This request can no longer be approved',
      text: 'The payment or deferred charge was already reversed or changed. Reject it with a note.',
    };
  }
  return null;
}

// REQ-102 (option two, recipe 4.4 request and decision page): one student's request to cancel paid or deferred extra
// hours. The Coordinator or Administrator approves it (refund to the wallet, or the charge removed from the next
// installment) or rejects it with a note. Afterwards the page shows who decided, when and why.
export default function ReversalDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [decision, setDecision] = useState(null); // 'approve' | 'reject' while a dialog is open
  // a 404 is not an error to retry: the request does not exist
  const { data, loading, error, reload } = useRemoteData(
    () =>
      getCancellationRequest(id).catch((err) => {
        if ([400, 404].includes(err?.response?.status)) return null;
        throw err;
      }),
    id,
  );

  if (error || data === null || data === undefined || (loading && data.id !== id)) {
    let body = (
      <LoadingState header={{ meta: 1 }} sections={[{ kind: 'details', rows: 4 }, 'table']} />
    );
    if (error) body = <ErrorState message={error} onRetry={reload} />;
    else if (data === null && !loading) {
      body = (
        <EmptyState
          title="Request not found"
          description="This cancellation request does not exist. Go back to the list and pick another one."
          action={
            <Button variant="contained" onClick={() => navigate(LIST_PATH)}>
              Back to extra-hours cancellations
            </Button>
          }
        />
      );
    }
    return (
      <PageContainer>
        <PageHeader
          title="Cancellation request"
          description="A student's request to cancel paid or deferred extra hours."
        />
        <SectionCard>{body}</SectionCard>
      </PageContainer>
    );
  }

  const request = data.request ?? {};
  const alert = statusAlert(data);
  const pendingAndDecidable = data.status === 'pending';

  return (
    <PageContainer>
      <PageHeader
        title={`${data.student?.fullName ?? 'Student'} - cancellation request`}
        description={`${request.totalHours ?? '-'} extra hours for ${termLabel(request.term)}, ${formatMoney(request.totalCost)}.`}
        meta={<StatusChip status={data.status} />}
        actions={
          pendingAndDecidable && (
            <Stack direction="row" spacing={1}>
              <Button variant="outlined" color="error" onClick={() => setDecision('reject')}>
                Reject
              </Button>
              {data.canDecide && (
                <Button variant="contained" onClick={() => setDecision('approve')}>
                  {APPROVE_LABELS[data.action]}
                </Button>
              )}
            </Stack>
          )
        }
      />

      {alert && (
        <InlineAlert severity={alert.severity} title={alert.title}>
          {alert.text}
        </InlineAlert>
      )}

      <SectionCard icon={AssignmentReturnOutlinedIcon} title="The student's request">
        <DetailsList
          items={[
            {
              label: 'Student',
              value: `${data.student?.fullName ?? '-'} (${data.student?.studentId ?? '-'})`,
            },
            { label: 'Reason', value: data.reason },
            { label: 'Asked on', value: formatDateTime(data.createdAt) },
            { label: 'Request status', value: <StatusChip status={data.status} /> },
          ]}
        />
      </SectionCard>

      <SectionCard icon={MoreTimeOutlinedIcon}
        title="Extra hours"
        description={`Approved on ${formatDate(request.decidedAt)}.`}
      >
        <DataTable
          columns={courseColumns}
          rows={(request.courses ?? []).map((course) => ({ ...course, id: course.courseCode }))}
          emptyTitle="No courses"
          emptyDescription="This request has no courses."
        />
      </SectionCard>

      <SectionCard icon={PaymentsOutlinedIcon}
        title={data.record?.deferredChargeRef ? 'Deferred charge' : 'Payment'}
        description="The record that settled this request."
      >
        <DetailsList items={recordItems(data.record)} />
      </SectionCard>

      <SectionCard icon={EventNoteOutlinedIcon}
        title="Advising schedule"
        description="Courses of this request that approving removes."
      >
        <DetailsList items={scheduleItems(data.schedule)} />
      </SectionCard>

      <SectionCard icon={HistoryOutlinedIcon} title="History" description="Every step of this request, oldest first." flush>
        <DataTable
          columns={historyColumns}
          rows={(data.history ?? []).map((step, index) => ({ ...step, id: String(index) }))}
          emptyTitle="No history"
          emptyDescription="Nothing has happened to this request yet."
        />
      </SectionCard>

      {pendingAndDecidable && (
        <CancellationDecisionDialog
          decision={decision}
          request={data}
          onClose={() => setDecision(null)}
          onDecided={() => {
            setDecision(null);
            reload();
          }}
        />
      )}
    </PageContainer>
  );
}
