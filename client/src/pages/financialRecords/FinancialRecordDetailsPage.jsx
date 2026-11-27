import { useNavigate, useParams } from 'react-router-dom';
import { Box, Button, Stack } from '@mui/material';
import { getFinancialRecord } from '../../api/financialRecords';
import { withRememberedSearch } from '../../layouts/trail';
import { ROLE_LABELS } from '../../utils/constants';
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
import useLoad from '../dashboard/useLoad';
import { formatDate, formatDateTime, formatMoney } from '../myExtraHours/format';
import { methodLabel, optionLabel, referenceTypeLabel, shortId } from './financialRecordsOptions';
import { CourseCell } from '../../components/CourseCells';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import MoreTimeOutlinedIcon from '@mui/icons-material/MoreTimeOutlined';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import ReceiptOutlinedIcon from '@mui/icons-material/ReceiptOutlined';
import UndoOutlinedIcon from '@mui/icons-material/UndoOutlined';

const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });
const Mono = ({ children }) => (
  <Box component="span" sx={mono}>
    {children}
  </Box>
);

const courseColumns = [
  { key: 'courseCode', header: 'Course', render: (c) => <CourseCell course={c} /> },
  { key: 'hours', header: 'Hours' },
  { key: 'isRepeat', header: 'Repeat', render: (c) => (c.isRepeat ? 'Yes' : 'No') },
  { key: 'subtotal', header: 'Subtotal', align: 'right', render: (c) => formatMoney(c.subtotal) },
];
const attemptColumns = [
  { key: 'relevantDate', header: 'Date', render: (a) => formatDate(a.relevantDate) },
  { key: 'status', header: 'Status', render: (a) => <StatusChip status={a.status} /> },
  { key: 'amount', header: 'Amount', align: 'right', render: (a) => formatMoney(a.amount) },
  { key: 'method', header: 'Method', render: (a) => methodLabel(a.method) || '-' },
  {
    key: 'reference',
    header: 'Reference',
    render: (a) => (a.reference ? <Mono>{a.reference}</Mono> : '-'),
  },
];

// "TXN-123" + "transaction" -> TXN-123 with "Transaction" after it; no reference -> "-"
function referenceValue(record) {
  if (!record.reference) return '-';
  const type = referenceTypeLabel(record.referenceType);
  return (
    <>
      <Mono>{record.reference}</Mono>
      {type && ` (${type})`}
    </>
  );
}

// REQ-101: one extra-hours financial record (payment, deferred charge or reversal) opened from the list's search or
// filter results, with its student, the approved request it settles, any reversal and the other attempts.
export default function FinancialRecordDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  // Reloads when another attempt is opened (the id changes) and on retry.
  // A 404 is not an error to retry: the record does not exist, so it becomes null and shows "Record not found".
  const {
    data: record,
    loading,
    error,
    reload,
  } = useLoad(
    () =>
      getFinancialRecord(id).catch((err) => {
        if (err?.response?.status === 404) return null;
        throw err;
      }),
    id,
  );

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || record === undefined)
    return <LoadingState header={{ meta: 1 }} sections={[{ kind: 'details', rows: 4 }, 'table']} />;
  if (record === null) {
    return (
      <EmptyState
        title="Record not found"
        description="This financial record does not exist. Go back to the list and pick another one."
        action={
          <Button
            variant="contained"
            onClick={() => navigate(withRememberedSearch('/financial-records'))}
          >
            Back to financial records
          </Button>
        }
      />
    );
  }

  const { student, request, reversal, installment } = record;
  const otherAttempts = record.otherAttempts ?? [];
  // The record still points at a request whose document was deleted: the server keeps its id and code, the rest is null
  // (decision is a required field, so it is only null then)
  const requestMissing = Boolean(request) && !request.decision;
  const recordItems = [
    { label: 'Status', value: <StatusChip status={record.status} /> },
    { label: 'Amount', value: formatMoney(record.amount) },
    { label: 'Settlement option', value: optionLabel(record.option) },
    { label: 'Payment method', value: methodLabel(record.method) || '-' },
    { label: 'Reference', value: referenceValue(record) },
    { label: 'Relevant date', value: formatDate(record.relevantDate) },
    { label: 'Created', value: formatDateTime(record.createdAt) },
    record.paidAt && { label: 'Paid on', value: formatDateTime(record.paidAt) },
    record.failureReason && { label: 'Failure reason', value: record.failureReason },
    installment && {
      label: 'Installment',
      value: [installment.label, installment.dueDate && `due ${formatDate(installment.dueDate)}`]
        .filter(Boolean)
        .join(', '),
    },
  ].filter(Boolean);

  return (
    <PageContainer maxWidth="lg">
      <PageHeader
        title={`Financial record ${record.reference ?? shortId(record.id)}`}
        description="A payment, deferred charge or reversal of an approved extra-hours request."
        meta={<StatusChip status={record.status} />}
      />

      <SectionCard icon={ReceiptOutlinedIcon} title="Record">
        <DetailsList columns={2} items={recordItems} />
      </SectionCard>

      <SectionCard icon={PersonOutlinedIcon} title="Student">
        {student ? (
          <DetailsList
            columns={2}
            items={[
              { label: 'Name', value: student.fullName },
              {
                label: 'Student ID',
                value: student.studentId ? <Mono>{student.studentId}</Mono> : '-',
              },
              { label: 'Email', value: student.email },
            ]}
          />
        ) : (
          <InlineAlert severity="warning">
            The student linked to this record no longer exists.
          </InlineAlert>
        )}
      </SectionCard>

      <SectionCard icon={MoreTimeOutlinedIcon} title="Extra-hours request">
        {request && requestMissing && (
          <Stack spacing={2}>
            <DetailsList
              items={[
                { label: 'Request ID', value: <Mono>{request.code ?? shortId(request.id)}</Mono> },
              ]}
            />
            <InlineAlert severity="warning">
              The extra-hours request linked to this record no longer exists.
            </InlineAlert>
          </Stack>
        )}
        {request && !requestMissing && (
          <>
            <DetailsList
              columns={2}
              items={[
                { label: 'Request ID', value: <Mono>{request.code ?? shortId(request.id)}</Mono> },
                { label: 'Term', value: request.term?.label },
                { label: 'Total hours', value: request.totalHours },
                {
                  label: 'Total cost',
                  value: request.totalCost != null ? formatMoney(request.totalCost) : '-',
                },
                {
                  label: 'Decision',
                  value: request.decision ? <StatusChip status={request.decision} /> : '-',
                },
                {
                  label: 'Settlement status',
                  value: request.settlementStatus ? (
                    <StatusChip status={request.settlementStatus} />
                  ) : (
                    '-'
                  ),
                },
              ]}
            />
            {(request.courses?.length ?? 0) > 0 && (
              <Box sx={{ mt: 2.5 }}>
                <DataTable
                  columns={courseColumns}
                  rows={request.courses}
                  getRowId={(c) => c.courseCode}
                  emptyTitle="No courses"
                />
              </Box>
            )}
          </>
        )}
        {!request && (
          <InlineAlert severity="warning">
            The extra-hours request linked to this record no longer exists.
          </InlineAlert>
        )}
      </SectionCard>

      {reversal && (
        <SectionCard icon={UndoOutlinedIcon} title="Reversal">
          <DetailsList
            columns={2}
            items={[
              { label: 'Date', value: formatDateTime(reversal.at) },
              {
                label: 'By',
                value: reversal.by
                  ? [
                      reversal.by.fullName,
                      reversal.by.email,
                      ROLE_LABELS[reversal.by.role] ?? reversal.by.role,
                    ]
                      .filter(Boolean)
                      .join(', ')
                  : '-',
              },
              { label: 'Reason', value: reversal.reason },
              reversal.walletTransactionId && {
                label: 'Wallet transaction',
                value: <Mono>{reversal.walletTransactionId}</Mono>,
              },
            ].filter(Boolean)}
          />
        </SectionCard>
      )}

      {otherAttempts.length > 0 && (
        <SectionCard icon={HistoryOutlinedIcon}
          title="Other attempts for this request"
          description="Earlier or later payments and deferrals of the same request. Open one to see its details."
        >
          <DataTable
            columns={attemptColumns}
            rows={otherAttempts}
            onRowClick={(a) => navigate(`/financial-records/${a.id}`)}
            emptyTitle="No other attempts"
          />
        </SectionCard>
      )}
    </PageContainer>
  );
}
