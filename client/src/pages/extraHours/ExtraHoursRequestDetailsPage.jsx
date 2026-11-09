import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { listExtraCreditRequests } from '../../api/advisingSchedules';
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
  WorkflowStepper,
} from '../../ui';
import { formatEgp } from './formatEgp';
import { SETTLEMENT_NOT_STARTED, settlementOptionLabel } from './extraHoursOptions';
import ExtraHoursDecisionDialog from './ExtraHoursDecisionDialog';

const STEPS = ['Submitted', 'Coordinator decision', 'Student settlement', 'Settled'];
const SETTLED = ['paid', 'deferred_to_next_installment'];
const SETTLEMENT_FAILED = ['failed', 'cancelled', 'refunded'];

// where the request is: pending -> decision step; rejected/withdrawn -> decision step failed;
// approved -> settlement step until the student pays or defers
function progress(request) {
  const decision = request.decision?.status;
  const settlement = request.settlement?.status;
  if (decision === 'pending') return { activeStep: 1, failed: false };
  if (decision !== 'approved') return { activeStep: 1, failed: true };
  if (SETTLED.includes(settlement)) return { activeStep: STEPS.length, failed: false };
  return { activeStep: 2, failed: SETTLEMENT_FAILED.includes(settlement) };
}

const yesNo = (value) => (value === true ? 'Passed' : value === false ? 'Failed' : '—');

// REQ-084: one request with its courses, itemized cost, eligibility checks, decision and settlement.
// REQ-087: while it is pending, the Coordinator approves or rejects it with a response note.
export default function ExtraHoursRequestDetailsPage() {
  const { id } = useParams();
  const [request, setRequest] = useState(null);
  const [error, setError] = useState('');
  const [deciding, setDeciding] = useState(null); // 'approved' | 'rejected' while the dialog is open

  const load = useCallback(() => {
    setError('');
    listExtraCreditRequests()
      .then((items) => {
        const found = items.find((r) => r.id === id);
        if (found) setRequest(found);
        else setError('This request was not found.');
      })
      .catch((err) => setError(getErrorMessage(err)));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!request) return <LoadingState />;

  const e = request.eligibility;
  const pending = request.decision?.status === 'pending';
  const canDecide = pending && request.canDecide !== false;
  const { activeStep, failed } = progress(request);
  const courseColumns = [
    { key: 'code', header: 'Course' },
    { key: 'hours', header: 'Hours' },
    { key: 'type', header: 'Type', render: (c) => (c.isRepeated ? 'Repeated' : 'New') },
    { key: 'rate', header: 'Rate per hour', render: (c) => formatEgp(c.rate) },
    { key: 'cost', header: 'Cost', render: (c) => formatEgp(c.cost) },
  ];

  return (
    <PageContainer maxWidth="lg">
      <PageHeader
        title={`Extra hours for ${request.student?.fullName}`}
        description="Details of this extra-hours request."
        meta={<StatusChip status={request.decision?.status} />}
        actions={
          canDecide && (
            <>
              <Button color="error" variant="outlined" startIcon={<CloseIcon />} onClick={() => setDeciding('rejected')}>
                Reject
              </Button>
              <Button variant="contained" startIcon={<CheckIcon />} onClick={() => setDeciding('approved')}>
                Approve
              </Button>
            </>
          )
        }
      />

      {pending && !canDecide && (
        <InlineAlert severity="warning" title="This request cannot be approved or rejected">
          It was saved by an older version of the system, before requests were given an ID. Ask the advisor to
          make the request again from the student's page.
        </InlineAlert>
      )}

      <SectionCard title="Progress">
        <WorkflowStepper steps={STEPS} activeStep={activeStep} failed={failed} />
      </SectionCard>

      <SectionCard title="Request">
        <DetailsList
          columns={2}
          items={[
            { label: 'Student', value: `${request.student?.fullName} (${request.student?.studentId})` },
            { label: 'Major', value: request.student?.major },
            { label: 'Requesting advisor', value: request.advisor?.fullName },
            { label: 'Term', value: request.term?.label },
            { label: 'Requested extra hours', value: request.requestedHours },
            { label: 'Submitted', value: dayjs(request.requestedAt).format('D MMM YYYY HH:mm') },
          ]}
        />
      </SectionCard>

      <SectionCard title="Courses and itemized cost" description={`Total: ${formatEgp(request.totalCost)}`}>
        <DataTable
          columns={courseColumns}
          rows={request.courses.map((c, i) => ({ ...c, id: `${c.courseId}-${i}` }))}
          emptyTitle="No courses"
        />
      </SectionCard>

      <SectionCard
        title="Eligibility checks"
        description={e ? undefined : 'Not recorded: this request was made before eligibility checks were saved.'}
      >
        <DetailsList
          columns={2}
          items={[
            { label: 'Not on academic probation', value: yesNo(e?.notOnProbation) },
            { label: 'Graduating within one year', value: e ? (e.isGraduatingWithinYear ? 'Yes' : 'No') : '—' },
            {
              label: 'Extra hours after this request',
              value: e ? `${e.extraHoursAfterRequest}${e.extraHoursLimit ? ` of ${e.extraHoursLimit} allowed` : ''}` : '—',
            },
            {
              label: 'Projected total credit hours',
              value: e ? `${e.projectedTotalCredits} of ${e.maxTotalCredits} maximum` : '—',
            },
            { label: 'Overall', value: yesNo(e?.passed) },
          ]}
        />
      </SectionCard>

      <SectionCard title="Decision and settlement">
        <DetailsList
          columns={2}
          items={[
            { label: 'Coordinator decision', value: <StatusChip status={request.decision?.status} /> },
            {
              label: 'Decided on',
              value: request.decision?.decidedAt ? dayjs(request.decision.decidedAt).format('D MMM YYYY HH:mm') : '—',
            },
            { label: 'Response note', value: request.decision?.note || '—' },
            { label: 'Settlement option', value: settlementOptionLabel(request.settlement?.option) },
            {
              label: 'Settlement status',
              value: <StatusChip status={request.settlement?.status ?? SETTLEMENT_NOT_STARTED} />,
            },
          ]}
        />
      </SectionCard>

      <ExtraHoursDecisionDialog
        request={request}
        decision={deciding}
        onClose={() => setDeciding(null)}
        onDecided={() => {
          setDeciding(null);
          load();
        }}
      />
    </PageContainer>
  );
}