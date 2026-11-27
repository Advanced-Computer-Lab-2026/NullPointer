import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { getMyExitExamRequest } from '../../api/myExitExam';
import { EXIT_EXAM_STATUS } from '../../utils/constants';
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
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import QuestionAnswerOutlinedIcon from '@mui/icons-material/QuestionAnswerOutlined';
import TimelineOutlinedIcon from '@mui/icons-material/TimelineOutlined';

const STEPS = ['Requested', 'Under review', 'Decided'];
// WorkflowStepper: activeStep = the current step; steps.length = all done. A rejection stops on "Decided" (failed).
const stepOf = (status) => {
  if (status === EXIT_EXAM_STATUS.PENDING) return 1;
  if (status === EXIT_EXAM_STATUS.REJECTED) return 2;
  return STEPS.length;
};
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY') : '—');
const formatDateTime = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '—');

// REQ-115: one exit-exam request: where it is, and what the Coordinator answered.
export default function MyExitExamRequestDetailsPage() {
  const { id } = useParams();
  const [request, setRequest] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    getMyExitExamRequest(id)
      .then(setRequest)
      .catch((err) => setError(getErrorMessage(err)));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!request)
    return <LoadingState header={{ meta: 1 }} sections={[{ kind: 'details', rows: 4 }, 'table']} />;

  const historyColumns = [
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    { key: 'by', header: 'By', render: (row) => row.by?.fullName ?? '—' },
    { key: 'at', header: 'When', render: (row) => formatDateTime(row.at) },
    { key: 'note', header: 'Note', render: (row) => row.note || '—' },
  ];

  return (
    <PageContainer maxWidth="md">
      <PageHeader
        title={`Exit exam for ${request.courseCode}`}
        description="Your advisor asked the Coordinator to cover this course with an exit exam."
        meta={<StatusChip status={request.status} />}
      />
      <SectionCard icon={TimelineOutlinedIcon} title="Progress">
        <WorkflowStepper
          steps={STEPS}
          activeStep={stepOf(request.status)}
          failed={request.status === EXIT_EXAM_STATUS.REJECTED}
        />
      </SectionCard>
      <SectionCard icon={AssignmentOutlinedIcon} title="Request">
        <DetailsList
          items={[
            { label: 'Course', value: request.courseCode },
            { label: 'Reason', value: request.reason },
            { label: 'Requested by', value: request.advisor ?? '—' },
            { label: 'Requested on', value: formatDate(request.requestedAt) },
          ]}
        />
      </SectionCard>
      <SectionCard icon={QuestionAnswerOutlinedIcon} title="Coordinator response">
        {request.decision ? (
          <DetailsList
            items={[
              { label: 'Decision', value: <StatusChip status={request.status} /> },
              { label: 'Decided by', value: request.decision.by ?? '—' },
              { label: 'Decided on', value: formatDate(request.decision.at) },
              { label: 'Response', value: request.decision.note || 'No comment was left.' },
            ]}
          />
        ) : (
          <InlineAlert severity="info">
            Waiting for the Coordinator’s decision. You will see the response here once it is made.
          </InlineAlert>
        )}
      </SectionCard>
      <SectionCard icon={HistoryOutlinedIcon} title="History">
        <DataTable
          columns={historyColumns}
          rows={request.history.map((entry, index) => ({ id: String(index), ...entry }))}
          loading={false}
          emptyTitle="No history yet"
          emptyDescription="Changes to this request appear here."
        />
      </SectionCard>
    </PageContainer>
  );
}
