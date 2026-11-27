import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@mui/material';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import { getErrorMessage } from '../../api/http';
import { downloadMyRecordPdf, getMyRecordDocument } from '../../api/myExtraHours';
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
  useNotify,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';
import { formatDate, formatDateTime, formatMoney, methodLabel, termLabel } from './format';
import { CourseCell } from '../../components/CourseCells';
import MoreTimeOutlinedIcon from '@mui/icons-material/MoreTimeOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';

const RECEIPT = 'payment_receipt';

// Loads the document; a record without one (404) or a malformed id (400) resolves to null, so the page can say so
// without a Retry that would never work.
const fetchDocument = (recordId) =>
  getMyRecordDocument(recordId).catch((err) => {
    if ([400, 404].includes(err.response?.status)) return null;
    throw err;
  });

const courseColumns = [
  { key: 'courseCode', header: 'Course', render: (c) => <CourseCell course={c} /> },
  { key: 'hours', header: 'Credit hours', align: 'right' },
  { key: 'isRepeat', header: 'Type', render: (c) => (c.isRepeat ? 'Repeated' : 'New') },
  { key: 'subtotal', header: 'Subtotal', align: 'right', render: (c) => formatMoney(c.subtotal) },
];

// The rows of the document: a paid receipt shows the payment method and transaction reference; a deferred-payment
// confirmation shows the installment, the amount due and the confirmation date (REQ-094).
function documentItems(doc) {
  const common = [
    {
      label: 'Student',
      value: `${doc.student?.fullName ?? '-'} (${doc.student?.studentId ?? '-'})`,
    },
    { label: 'Term', value: termLabel(doc.request?.term) },
  ];
  if (doc.kind === RECEIPT) {
    return [
      ...common,
      { label: 'Amount paid', value: formatMoney(doc.amount) },
      { label: 'Payment method', value: methodLabel(doc.payment?.method) },
      { label: 'Transaction reference', value: doc.payment?.transactionRef ?? '-' },
      { label: 'Paid on', value: formatDateTime(doc.payment?.paidAt) },
    ];
  }
  return [
    ...common,
    {
      label: doc.reversal ? 'Amount (no longer due)' : 'Amount due',
      value: formatMoney(doc.deferral?.amountDue),
    },
    { label: 'Installment', value: doc.deferral?.installment?.label ?? '-' },
    { label: 'Installment due date', value: formatDate(doc.deferral?.installment?.dueDate) },
    { label: 'Deferred-charge reference', value: doc.deferral?.deferredChargeRef ?? '-' },
    { label: 'Confirmed on', value: formatDateTime(doc.deferral?.confirmedAt) },
  ];
}

// The one-line page description: what the document is. A deferred-payment confirmation says it is not a receipt
// (REQ-094). REQ-102: a refund or a cancelled charge is told once, by the alert under the header.
function description(doc, isReceipt) {
  const amount = formatMoney(doc.amount);
  if (isReceipt) return `Proof of your ${amount} payment for approved extra hours.`;
  return doc.reversal
    ? `Confirmed that ${amount} was added to your next installment.`
    : `Confirms that ${amount} was added to your next installment. Nothing has been paid yet, so this is not a payment receipt.`;
}

// REQ-094 (recipe 4.2, details page): the advising student views a payment receipt or a deferred-payment confirmation
// and downloads it as a PDF. A deferred-payment confirmation is never labelled a paid receipt.
export default function ReceiptPage() {
  const { recordId } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const {
    data: doc,
    loading,
    error,
    reload,
  } = useRemoteData(() => fetchDocument(recordId), recordId);
  const [downloading, setDownloading] = useState(false);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (doc === undefined || (loading && String(doc?.id) !== recordId))
    return <LoadingState header={{ meta: 1 }} sections={[{ kind: 'details', rows: 4 }, 'table']} />;

  // No document for this record: retrying cannot help, so offer the way back instead.
  if (doc === null) {
    return (
      <PageContainer>
        <PageHeader
          title="Document not found"
          description="There is no payment receipt or deferred-payment confirmation for this record."
        />
        <SectionCard>
          <EmptyState
            title="No receipt or confirmation"
            description="Only a payment has a receipt and only a deferred charge has a confirmation. Open one from your payment history."
            action={
              <Button variant="contained" onClick={() => navigate('/extra-hours-payments')}>
                Go to payment history
              </Button>
            }
          />
        </SectionCard>
      </PageContainer>
    );
  }

  const isReceipt = doc.kind === RECEIPT;

  const download = async () => {
    setDownloading(true);
    try {
      await downloadMyRecordPdf(doc);
      notify.success(isReceipt ? 'Receipt downloaded.' : 'Confirmation downloaded.');
    } catch (err) {
      notify.error(`Could not download the PDF. ${getErrorMessage(err)}`);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title={doc.title}
        description={description(doc, isReceipt)}
        meta={<StatusChip status={doc.status} />}
        actions={
          <Button
            variant="contained"
            startIcon={<DownloadOutlinedIcon />}
            loading={downloading}
            onClick={download}
          >
            Download PDF
          </Button>
        }
      />

      {doc.reversal && (
        <InlineAlert
          severity="warning"
          title={isReceipt ? 'This payment was refunded' : 'This deferred charge was cancelled'}
        >
          {isReceipt
            ? `${formatMoney(doc.amount)} was refunded to your wallet on ${formatDateTime(doc.reversal.at)}.`
            : `It was removed from your installment on ${formatDateTime(doc.reversal.at)}. Nothing is due.`}
          {doc.reversal.reason ? ` Reason: ${doc.reversal.reason}` : ''}
        </InlineAlert>
      )}

      <SectionCard icon={PaymentsOutlinedIcon}
        title={isReceipt ? 'Payment' : 'Deferred payment'}
        description={
          isReceipt
            ? 'How and when you paid.'
            : 'The installment this amount is added to, and when you confirmed it.'
        }
      >
        <DetailsList items={documentItems(doc)} />
      </SectionCard>

      {doc.request && (
        <SectionCard icon={MoreTimeOutlinedIcon}
          title="Extra hours"
          description={`The ${doc.request.totalHours ?? '-'} extra hours this covers, course by course.`}
          actions={
            <Button
              variant="outlined"
              onClick={() => navigate(`/extra-hours-settlement/${doc.request.id}`)}
            >
              View request
            </Button>
          }
        >
          <DataTable
            columns={courseColumns}
            rows={doc.request.courses.map((course) => ({ ...course, id: course.courseCode }))}
            emptyTitle="No courses"
            emptyDescription="This request has no courses."
          />
        </SectionCard>
      )}
    </PageContainer>
  );
}
