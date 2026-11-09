import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { getErrorMessage } from '../../api/http';
import { getMyExtraHours } from '../../api/myExtraHours';
import {
  DataTable,
  DetailsList,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  WorkflowStepper,
} from '../../ui';
import { formatDate, formatHours, formatMoney, termLabel } from './format';
import { SETTLEMENT_STATUS } from '../../utils/constants';
import { SETTLEMENT_STEPS, settlementStep } from './settlementSteps';

// REQ-088 (recipe 4.2, details page): one Coordinator-approved extra-hours request with its courses, credit hours,
// price per hour, subtotals and total cost. REQ-090 adds the payment choice buttons to the header later.
export default function MyExtraHoursDetailsPage() {
  const { id } = useParams();
  const [request, setRequest] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    setRequest(null);
    getMyExtraHours(id)
      .then(setRequest)
      .catch((err) => setError(getErrorMessage(err)));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <PageContainer>
        <ErrorState
          title="Could not open this extra-hours request"
          message={error}
          onRetry={load}
        />
      </PageContainer>
    );
  }
  if (!request) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }

  const { activeStep, failed } = settlementStep(request.settlementStatus);
  // Only a request that still needs a payment choice tells the student what comes next.
  const awaitingChoice = [
    SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    SETTLEMENT_STATUS.FAILED,
  ].includes(request.settlementStatus);

  const courseColumns = [
    { key: 'courseCode', header: 'Code' },
    { key: 'courseName', header: 'Course', render: (row) => row.courseName || '-' },
    {
      key: 'type',
      header: 'Type',
      render: (row) => (row.isRepeat ? 'Repeated course' : 'New course'),
    },
    { key: 'hours', header: 'Credit hours', align: 'right' },
    {
      key: 'rate',
      header: 'Price per hour',
      align: 'right',
      render: (row) => formatMoney(row.rate),
    },
    {
      key: 'subtotal',
      header: 'Subtotal',
      align: 'right',
      render: (row) => formatMoney(row.subtotal),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={`Extra hours for ${termLabel(request.term)}`}
        description={
          awaitingChoice
            ? 'The courses and cost the Coordinator approved. You will choose how to pay for them next.'
            : 'The courses and cost the Coordinator approved.'
        }
        meta={<StatusChip status={request.settlementStatus} />}
      />
      <SectionCard title="Progress">
        <WorkflowStepper steps={SETTLEMENT_STEPS} activeStep={activeStep} failed={failed} />
      </SectionCard>
      <SectionCard title="Summary">
        <DetailsList
          items={[
            { label: 'Term', value: termLabel(request.term) },
            { label: 'Approved on', value: formatDate(request.decidedAt) },
            { label: 'Total extra hours', value: formatHours(request.totalHours) },
            { label: 'Total cost', value: formatMoney(request.totalCost) },
            { label: 'Coordinator note', value: request.responseNote },
          ]}
        />
      </SectionCard>
      <SectionCard
        title="Courses"
        description="Each course's price per hour is fixed at approval."
        flush
      >
        <DataTable
          columns={courseColumns}
          rows={request.courses}
          getRowId={(row) => row.courseCode}
          emptyTitle="No courses in this request"
          emptyDescription="Ask your advisor to check the request."
        />
      </SectionCard>
    </PageContainer>
  );
}
