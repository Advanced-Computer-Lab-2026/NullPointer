import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Stack } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import dayjs from 'dayjs';
import { getMandatoryRemoval } from '../../api/mandatoryRemovals';
import { getErrorMessage } from '../../api/http';
import { reasonLabel } from '../../utils/mandatoryRemoval';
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
import MandatoryRemovalDecisionDialog from './MandatoryRemovalDecisionDialog';
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import GavelOutlinedIcon from '@mui/icons-material/GavelOutlined';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import TimelineOutlinedIcon from '@mui/icons-material/TimelineOutlined';

const STEPS = ['Submitted', 'Coordinator decision', 'Decided'];
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY HH:mm') : '-');
const ACTION_LABELS = { requested: 'Requested', approved: 'Approved', rejected: 'Rejected' };
const ROLE_LABELS = { advisor: 'Advisor', coordinator: 'Coordinator' };
const SITTING_LABELS = {
  regular: 'regular sitting',
  first_makeup: 'first makeup',
  second_makeup: 'second makeup',
};

// The course in the student's record: failed or unattended, and which sitting it is on.
function courseInRecord(checks) {
  if (checks.courseReason === 'failed') {
    return `Failed (${SITTING_LABELS[checks.courseSitting] ?? 'sitting unknown'})`;
  }
  if (checks.courseReason === 'unattended') return 'Unattended';
  return 'Not failed or unattended in the record';
}

const historyColumns = [
  { key: 'at', header: 'When', render: (step) => formatDate(step.at) },
  { key: 'action', header: 'Action', render: (step) => ACTION_LABELS[step.action] ?? step.action },
  {
    key: 'by',
    header: 'By',
    render: (step) =>
      step.by
        ? `${step.by.fullName}${ROLE_LABELS[step.by.role] ? ` (${ROLE_LABELS[step.by.role]})` : ''}`
        : '-',
  },
  { key: 'note', header: 'Note', render: (step) => step.note || '-' },
];

// REQ-068: the Coordinator opens one removal request (from the list, with its search and filters) and sees its details.
// REQ-069: while it is pending, the Coordinator approves or rejects it with a response note, in a dialog that says what
// the decision does (UI_GUIDE recipe 4.4: request and decision).
export default function MandatoryRemovalDetailsPage() {
  const { id } = useParams();
  // `key` says which request and load the answer belongs to, so the page is loading while it differs
  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [deciding, setDeciding] = useState(null); // 'approved' | 'rejected' while the dialog is open
  const reload = () => setReloadKey((value) => value + 1);

  const key = `${id}#${reloadKey}`;
  useEffect(() => {
    let active = true;
    getMandatoryRemoval(id)
      .then((data) => {
        if (active) setResult({ key, data, error: '' });
      })
      .catch((err) => {
        if (active) setResult({ key, data: null, error: getErrorMessage(err) });
      });
    return () => {
      active = false;
    };
  }, [id, key]);

  const answered = result.key === key;
  if (answered && result.error) return <ErrorState message={result.error} onRetry={reload} />;
  const request = result.data;
  if (!request || request.id !== id)
    return <LoadingState header={{ meta: 1 }} sections={[{ kind: 'details', rows: 4 }, 'table']} />;

  const { checks } = request;
  const decided = !request.canDecide;
  return (
    <PageContainer maxWidth="lg">
      <PageHeader
        title={`Removal of ${request.courseCode}`}
        description={`Requested by ${request.advisor?.fullName ?? 'an advisor'} for ${request.student.fullName}.`}
        meta={<StatusChip status={request.status} />}
        actions={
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
        }
      />

      {/* UI revamp: the request and the student's record come first; progress and history move to the end. */}
      <SectionCard icon={AssignmentOutlinedIcon} title="Request">
        <Stack spacing={2.5}>
          <DetailsList
            columns={2}
            items={[
              {
                label: 'Student',
                value: `${request.student.fullName} (${request.student.studentId})`,
              },
              {
                label: 'Major and semester',
                value: [
                  request.student.major,
                  request.student.currentSemester && `semester ${request.student.currentSemester}`,
                ]
                  .filter(Boolean)
                  .join(', '),
              },
              {
                label: 'Course',
                value: request.courseName
                  ? `${request.courseCode} - ${request.courseName}`
                  : request.courseCode,
              },
              { label: 'Term', value: request.term?.label },
              { label: 'Reason', value: reasonLabel(request.reason) },
              {
                label: 'Requesting advisor',
                value: request.advisor
                  ? `${request.advisor.fullName} (${request.advisor.email})`
                  : null,
              },
              { label: 'Submitted', value: formatDate(request.createdAt) },
            ]}
          />
          <DetailsList columns={1} items={[{ label: 'Advisor note', value: request.note }]} />
        </Stack>
      </SectionCard>

      <SectionCard icon={HistoryEduOutlinedIcon}
        title="What the student's record shows"
        description="To check the advisor's reason. Every failed course counts, including one already taken out of the mandatory courses."
      >
        <DetailsList
          columns={3}
          items={[
            {
              label: 'Completed hours',
              value: `${checks.completedHours} (a deferral needs more than ${checks.deferralHoursThreshold})`,
            },
            {
              label: 'Failed courses',
              value: `${checks.failedCourses} (a second makeup needs one or two)`,
            },
            { label: `${request.courseCode} in the record`, value: courseInRecord(checks) },
          ]}
        />
      </SectionCard>

      {decided && (
        <SectionCard icon={GavelOutlinedIcon} title="Decision">
          <DetailsList
            columns={2}
            items={[
              { label: 'Decision', value: <StatusChip status={request.status} /> },
              { label: 'Decided by', value: request.decidedBy?.fullName },
              { label: 'Decided on', value: formatDate(request.decidedAt) },
              { label: 'Response note', value: request.decisionNote },
            ]}
          />
        </SectionCard>
      )}

      <SectionCard icon={TimelineOutlinedIcon}
        title="Progress and history"
        description="Where the request is and everything that happened to it, oldest first."
      >
        <Stack spacing={3}>
          <WorkflowStepper
            steps={STEPS}
            activeStep={decided ? STEPS.length : 1}
            failed={request.status === 'rejected'}
          />
          <DataTable
            dense
            columns={historyColumns}
            rows={request.history.map((step, index) => ({
              ...step,
              id: `${step.action}-${index}`,
            }))}
            emptyTitle="No history yet"
          />
        </Stack>
      </SectionCard>

      <MandatoryRemovalDecisionDialog
        request={request}
        decision={deciding}
        onClose={() => setDeciding(null)}
        onDecided={(updated) => {
          setDeciding(null);
          setResult({ key, data: updated, error: '' });
        }}
        onConflict={() => {
          setDeciding(null);
          reload();
        }}
      />
    </PageContainer>
  );
}
