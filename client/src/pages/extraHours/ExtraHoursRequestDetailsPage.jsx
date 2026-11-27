import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Stack } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import UndoIcon from '@mui/icons-material/Undo';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { getExtraHoursRequest, withdrawExtraHoursRequest } from '../../api/extraHours';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import {
  ConfirmDialog,
  DataTable,
  DetailsList,
  ErrorState,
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
import useRemoteData from './useRemoteData';
import { CourseCell } from '../../components/CourseCells';
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import TimelineOutlinedIcon from '@mui/icons-material/TimelineOutlined';

const STEPS = ['Submitted', 'Coordinator decision', 'Student settlement', 'Settled'];
const SETTLED = ['paid', 'deferred_to_next_installment'];
const SETTLEMENT_FAILED = ['failed', 'cancelled', 'refunded'];

// Where the request is: pending -> decision step; rejected or withdrawn -> decision step stopped;
// approved -> settlement step until the student pays or defers.
function progress(request) {
  const settlement = request.settlement?.status;
  if (request.status === 'pending') return { activeStep: 1, failed: false };
  if (request.status !== 'approved') return { activeStep: 1, failed: true };
  if (SETTLED.includes(settlement)) return { activeStep: STEPS.length, failed: false };
  return { activeStep: 2, failed: SETTLEMENT_FAILED.includes(settlement) };
}

const yesNo = (value) => (value ? 'Yes' : 'No');
const passed = (value) => (value ? 'Passed' : 'Failed');

// REQ-084: one request with its courses, itemized cost, eligibility checks, decision and settlement.
// REQ-087: while it is pending, the Coordinator approves or rejects it with a response note.
// REQ-095: the advising student, their Advisor and the Coordinator see its status and decision history.
// REQ-096: while it is pending, the Advisor can withdraw it.
export default function ExtraHoursRequestDetailsPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const notify = useNotify();
  const isStudent = user?.role === ROLES.ADVISING_STUDENT;
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [deciding, setDeciding] = useState(null); // 'approved' | 'rejected' while the dialog is open
  const {
    data: request,
    loading,
    error,
    reload,
  } = useRemoteData(() => getExtraHoursRequest(id), id);

  const withdraw = async () => {
    setWithdrawing(true);
    try {
      await withdrawExtraHoursRequest(id);
      notify.success(
        'Request withdrawn. Its hours no longer count, so you can make a new request.',
      );
      setWithdrawOpen(false);
      reload();
    } catch (err) {
      notify.error(`Could not withdraw the request. ${getErrorMessage(err)}`);
    } finally {
      setWithdrawing(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!request || (loading && request.id !== id))
    return <LoadingState header={{ meta: 1 }} sections={[{ kind: 'details', rows: 4 }, 'table']} />;

  const e = request.eligibility;
  const { activeStep, failed } = progress(request);
  const courseColumns = [
    { key: 'courseCode', header: 'Course', render: (c) => <CourseCell course={c} /> },
    { key: 'hours', header: 'Hours' },
    { key: 'isRepeat', header: 'Type', render: (c) => (c.isRepeat ? 'Repeated' : 'New') },
    { key: 'rate', header: 'Rate per hour', render: (c) => formatEgp(c.rate) },
    { key: 'subtotal', header: 'Cost', render: (c) => formatEgp(c.subtotal) },
  ];

  return (
    <PageContainer maxWidth="lg">
      <PageHeader
        title={isStudent ? 'Extra-hours request' : `Extra hours for ${request.student?.fullName}`}
        description={
          isStudent
            ? `${request.totalHours} extra credit hours requested by ${request.advisor?.fullName ?? 'your advisor'}.`
            : 'Details of this extra-hours request.'
        }
        meta={<StatusChip status={request.status} />}
        actions={
          request.canWithdraw ? (
            <Button
              color="error"
              variant="outlined"
              startIcon={<UndoIcon />}
              onClick={() => setWithdrawOpen(true)}
            >
              Withdraw request
            </Button>
          ) : (
            request.canDecide && (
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

      {/* REQ-095: one place for where the request is and everything that happened to it */}
      <SectionCard icon={TimelineOutlinedIcon}
        title="Request progress and history"
        description="The Coordinator decision and every payment step of this request, oldest first."
      >
        <Stack spacing={3}>
          <WorkflowStepper steps={STEPS} activeStep={activeStep} failed={failed} />
          <ExtraHoursHistory history={request.history} />
        </Stack>
      </SectionCard>

      <SectionCard icon={AssignmentOutlinedIcon} title="Request">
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
            { label: 'Requested extra hours', value: request.totalHours },
            { label: 'Submitted', value: dayjs(request.createdAt).format('D MMM YYYY HH:mm') },
            {
              label: 'Settlement option',
              value: settlementOptionLabel(request.settlement?.option),
            },
          ]}
        />
      </SectionCard>

      <SectionCard icon={ReceiptLongOutlinedIcon}
        title="Courses and itemized cost"
        description={`Total: ${formatEgp(request.totalCost)}`}
      >
        <DataTable
          columns={courseColumns}
          rows={request.courses.map((c, i) => ({ ...c, id: `${c.courseId}-${i}` }))}
          emptyTitle="No courses"
        />
      </SectionCard>

      {e && (
        <SectionCard icon={FactCheckOutlinedIcon}
          title="Eligibility checks"
          description="Each rule as it was checked when the request was made. Approval checks them again."
        >
          <DetailsList
            columns={2}
            items={[
              { label: 'Not on academic probation', value: passed(e.notOnProbation) },
              { label: 'Graduating within one year', value: yesNo(e.graduatingWithinYear) },
              { label: 'Credit-hour allowance', value: e.allowance ?? 'None for this semester' },
              { label: 'Hours already in the draft', value: e.scheduledHours },
              { label: 'Hours in other open requests', value: e.otherExtraHours },
              {
                label: 'Projected total hours',
                value: `${e.projectedHours} of ${e.maximumHours} maximum`,
              },
              {
                label: 'Hours above the allowance',
                value:
                  e.hoursAboveAllowanceLimit === null
                    ? `${e.hoursAboveAllowance} (no limit: graduating within one year)`
                    : `${e.hoursAboveAllowance} of ${e.hoursAboveAllowanceLimit} allowed`,
              },
              { label: 'Overall', value: passed(e.passed) },
            ]}
          />
        </SectionCard>
      )}

      <ConfirmDialog
        open={withdrawOpen}
        title="Withdraw this extra-hours request?"
        description={`The request for ${request.totalHours} extra hours (${formatEgp(request.totalCost)}) is withdrawn before the Coordinator decides. This cannot be undone. Its hours no longer count, so you can make a new request.`}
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
          reload();
        }}
      />
    </PageContainer>
  );
}
