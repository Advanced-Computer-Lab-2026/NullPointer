import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@mui/material';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { getGraduationReview } from '../../api/graduationReviews';
import useAuth from '../../hooks/useAuth';
import { GRADUATION_PLAN_STATUS, ROLES } from '../../utils/constants';
import DecideGraduationPlanDialog from '../graduationPlans/DecideGraduationPlanDialog';
import {
  DataTable,
  DetailsList,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../../ui';
import DateRangeOutlinedIcon from '@mui/icons-material/DateRangeOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import MapOutlinedIcon from '@mui/icons-material/MapOutlined';

const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

const TERM_COLUMNS = [
  { key: 'term', header: 'Term', render: (term) => `${term.season} ${term.semester}` },
  { key: 'courses', header: 'Courses', render: (term) => term.courseCodes.join(', ') || '-' },
  { key: 'hours', header: 'Credit hours', render: (term) => term.creditHours, align: 'right' },
];

const HISTORY_COLUMNS = [
  { key: 'status', header: 'Status', render: (entry) => <StatusChip status={entry.status} /> },
  { key: 'by', header: 'By', render: (entry) => entry.by?.fullName ?? '-' },
  { key: 'at', header: 'When', render: (entry) => formatDate(entry.at) },
  { key: 'note', header: 'Note', render: (entry) => entry.note || '-' },
];

export default function GraduationReviewDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [state, setState] = useState({ plan: null, loading: true, error: '' });
  const [deciding, setDeciding] = useState(null); // REQ-113: 'accepted' or 'rejected' while that dialog is open

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    getGraduationReview(id)
      .then((plan) => setState({ plan, loading: false, error: '' }))
      .catch((err) => setState({ plan: null, loading: false, error: getErrorMessage(err) }));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (state.loading) {
    return (
      <PageContainer>
        <LoadingState header={{ meta: 1 }} sections={[{ kind: 'details', rows: 4 }, 'table']} />
      </PageContainer>
    );
  }
  if (state.error) {
    return (
      <PageContainer>
        <ErrorState message={state.error} onRetry={load} />
      </PageContainer>
    );
  }

  const { plan } = state;

  // REQ-113: only a Coordinator decides, and only a submitted plan (the server checks both again).
  const canDecide =
    user?.role === ROLES.COORDINATOR && plan.status === GRADUATION_PLAN_STATUS.SUBMITTED;

  // After a decision the dialog has already shown its success message. An accepted plan is reloaded and shows its new
  // status. A rejected plan goes back to a draft that only its advisor can see, so this page would no longer find it
  // (404): go back to the list instead.
  const handleDecided = (decided) => {
    setDeciding(null);
    if (decided?.status === GRADUATION_PLAN_STATUS.DRAFT) navigate('/graduation-reviews');
    else load();
  };

  // The Coordinator who accepted the plan: the latest history entry of the acceptance.
  const acceptedBy = [...(plan.history ?? [])]
    .reverse()
    .find((entry) => entry.status === GRADUATION_PLAN_STATUS.ACCEPTED)?.by?.fullName;

  return (
    <PageContainer>
      <PageHeader
        title={`Graduation plan of ${plan.student?.user?.fullName ?? plan.student?.studentId ?? 'student'}`}
        description="The planned terms of this submitted plan and every change to its status."
        meta={<StatusChip status={plan.status} />}
        actions={
          canDecide && (
            <>
              <Button variant="outlined" color="error" onClick={() => setDeciding('rejected')}>
                Reject
              </Button>
              <Button variant="contained" onClick={() => setDeciding('accepted')}>
                Accept
              </Button>
            </>
          )
        }
      />
      <SectionCard icon={MapOutlinedIcon} title="Plan details">
        <DetailsList
          items={[
            { label: 'Student', value: plan.student?.user?.fullName },
            { label: 'Student ID', value: plan.student?.studentId },
            { label: 'Advisor', value: plan.advisor?.fullName },
            { label: 'Submitted', value: formatDate(plan.submittedAt) },
            { label: 'Last updated', value: formatDate(plan.updatedAt) },
            { label: 'Response note', value: plan.responseNote },
            // The decision of an accepted plan, read-only (a rejected plan is a private draft again).
            ...(plan.status === GRADUATION_PLAN_STATUS.ACCEPTED
              ? [
                  { label: 'Decided by', value: acceptedBy ?? '-' },
                  { label: 'Decided', value: formatDate(plan.decidedAt) },
                ]
              : []),
          ]}
        />
      </SectionCard>
      <SectionCard icon={DateRangeOutlinedIcon} title="Planned terms">
        <DataTable
          columns={TERM_COLUMNS}
          rows={plan.terms}
          getRowId={(term) => term.order}
          emptyTitle="No terms planned"
          emptyDescription="This plan has no courses placed in a term."
        />
      </SectionCard>
      <SectionCard icon={HistoryOutlinedIcon} title="History">
        <DataTable
          columns={HISTORY_COLUMNS}
          rows={plan.history}
          getRowId={(entry) => `${entry.status}-${entry.at}`}
          emptyTitle="No history yet"
          emptyDescription="Changes to the plan's status will show here."
        />
      </SectionCard>

      {canDecide && (
        <DecideGraduationPlanDialog
          key={plan._id ?? id}
          open={Boolean(deciding)}
          decision={deciding ?? undefined}
          planId={plan._id ?? id}
          studentName={plan.student?.user?.fullName}
          studentId={plan.student?.studentId}
          advisorName={plan.advisor?.fullName}
          terms={plan.terms}
          onClose={() => setDeciding(null)}
          onDecided={handleDecided}
        />
      )}
    </PageContainer>
  );
}
