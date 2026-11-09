import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Stack } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import UndoIcon from '@mui/icons-material/Undo';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { getExtraCreditRequest, withdrawExtraCreditRequest } from '../../api/advisingSchedules';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import {
  ConfirmDialog,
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
  useNotify,
} from '../../ui';
import { formatEgp } from './formatEgp';
import { settlementOptionLabel } from './extraHoursOptions';
import ExtraHoursDecisionDialog from './ExtraHoursDecisionDialog';
import ExtraHoursHistory from './ExtraHoursHistory';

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
// REQ-095: the advising student, their Advisor and the Coordinator see its status and decision history.
// REQ-096: while it is pending, the Advisor can withdraw it.
export default function ExtraHoursRequestDetailsPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const notify = useNotify();
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const isCoordinator = user?.role === ROLES.COORDINATOR;
  const isStudent = user?.role === ROLES.ADVISING_STUDENT;
  const [request, setRequest] = useState(null);
  const [error, setError] = useState('');
  const [deciding, setDeciding] = useState(null); // 'approved' | 'rejected' while the dialog is open

  const load = useCallback(() => {
    setError('');
    getExtraCreditRequest(id)
      .then(setRequest)
      .catch((err) => setError(getErrorMessage(err)));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const withdraw = async () => {
    setWithdrawing(true);
    try {
      await withdrawExtraCreditRequest(id);
      notify.success('Request withdrawn. Its hours are released, so you can make a new request.');
      setWithdrawOpen(false);
      load();
    } catch (err) {
      notify.error(`Could not withdraw the request. ${getErrorMessage(err)}`);
    } finally {
      setWithdrawing(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!request) return <LoadingState />;

  const e = request.eligibility;
  const pending = request.decision?.status === 'pending';
  // the server says whether this viewer may decide (Coordinator, pending, saved with an id)
  const canDecide = Boolean(request.canDecide);
  // REQ-096: the Advisor may withdraw only before the Coordinator decides (the server says when)
  const canWithdraw = Boolean(request.canWithdraw);
  const showLegacyWarning = isCoordinator && pending && request.legacy;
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
        title={isStudent ? 'Extra-hours request' : `Extra hours for ${request.student?.fullName}`}
        description={
          isStudent
            ? `${request.requestedHours} extra credit hours requested by ${request.advisor?.fullName ?? 'your advisor'}.`
            : 'Details of this extra-hours request.'
        }
        meta={<StatusChip status={request.decision?.status} />}
        actions={
          canWithdraw ? (
            <Button
              color="error"
              variant="outlined"
              startIcon={<UndoIcon />}
              onClick={() => setWithdrawOpen(true)}
            >
              Withdraw request
            </Button>
          ) : (
            canDecide && (
              <>
                <Button
                  color="error"
                  variant="outlined"
                  startIcon={<CloseIcon />}
                  onClick={() => setDeciding('rejected')}
                >
                  Reject
                </Button>
                <Button
                  variant="contained"
                  startIcon={<CheckIcon />}
                  onClick={() => setDeciding('approved')}
                >
                  Approve
                </Button>
              </>
            )
          )
        }
      />

      {showLegacyWarning && (
        <InlineAlert severity="warning" title="This request cannot be approved or rejected">
          It was saved by an older version of the system, before requests were given an ID. Ask the
          advisor to make the request again from the student's page.
        </InlineAlert>
      )}

      {/* REQ-095: one place for where the request is and everything that happened to it */}
      <SectionCard
        title="Request progress and history"
        description="The Coordinator decision and every payment step of this request, oldest first."
      >
        <Stack spacing={3}>
          <WorkflowStepper steps={STEPS} activeStep={activeStep} failed={failed} />
          <ExtraHoursHistory history={request.history} />
        </Stack>
      </SectionCard>

      <SectionCard title="Request">
        <DetailsList
          columns={2}
          items={[
            {
              label: 'Student',
              value: `${request.student?.fullName} (${request.student?.studentId})`,
            },
            { label: 'Major', value: request.student?.major },
            { label: 'Requesting advisor', value: request.advisor?.fullName },
            { label: 'Term', value: request.term?.label },
            { label: 'Requested extra hours', value: request.requestedHours },
            { label: 'Submitted', value: dayjs(request.requestedAt).format('D MMM YYYY HH:mm') },
            {
              label: 'Settlement option',
              value: settlementOptionLabel(request.settlement?.option),
            },
          ]}
        />
      </SectionCard>

      <SectionCard
        title="Courses and itemized cost"
        description={`Total: ${formatEgp(request.totalCost)}`}
      >
        <DataTable
          columns={courseColumns}
          rows={request.courses.map((c, i) => ({ ...c, id: `${c.courseId}-${i}` }))}
          emptyTitle="No courses"
        />
      </SectionCard>

      <SectionCard
        title="Eligibility checks"
        description={
          e
            ? undefined
            : 'Not recorded: this request was made before eligibility checks were saved.'
        }
      >
        <DetailsList
          columns={2}
          items={[
            { label: 'Not on academic probation', value: yesNo(e?.notOnProbation) },
            {
              label: 'Graduating within one year',
              value: e ? (e.isGraduatingWithinYear ? 'Yes' : 'No') : '—',
            },
            {
              label: 'Extra hours after this request',
              value: e
                ? `${e.extraHoursAfterRequest}${e.extraHoursLimit ? ` of ${e.extraHoursLimit} allowed` : ''}`
                : '—',
            },
            {
              label: 'Projected total credit hours',
              value: e ? `${e.projectedTotalCredits} of ${e.maxTotalCredits} maximum` : '—',
            },
            { label: 'Overall', value: yesNo(e?.passed) },
          ]}
        />
      </SectionCard>

      <ConfirmDialog
        open={withdrawOpen}
        title="Withdraw this extra-hours request?"
        description={`The request for ${request.requestedHours} extra hours (${formatEgp(request.totalCost)}) is withdrawn before the Coordinator decides. This cannot be undone. Its hours are released, so you can make a new request.`}
        confirmLabel="Withdraw"
        tone="error"
        loading={withdrawing}
        onClose={() => setWithdrawOpen(false)}
        onConfirm={withdraw}
      />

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
