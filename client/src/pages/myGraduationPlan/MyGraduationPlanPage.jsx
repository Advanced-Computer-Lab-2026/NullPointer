import { useCallback, useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { getMyGraduationPlan } from '../../api/myGraduationPlan';
import {
  DataTable,
  DetailsList,
  EmptyState,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../../ui';
import DateRangeOutlinedIcon from '@mui/icons-material/DateRangeOutlined';
import MapOutlinedIcon from '@mui/icons-material/MapOutlined';

const date = (value) => (value ? dayjs(value).format('D MMM YYYY') : '—');

const termColumns = [
  { key: 'term', header: 'Term', render: (term) => `${term.season} semester ${term.semester}` },
  {
    key: 'courses',
    header: 'Courses',
    render: (term) => term.courseCodes.join(', ') || 'No courses',
  },
  {
    key: 'creditHours',
    header: 'Credit hours',
    align: 'right',
    render: (term) => `${term.creditHours} hours`,
  },
];

export default function MyGraduationPlanPage() {
  const [state, setState] = useState({ plan: null, loading: true, error: '' });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    getMyGraduationPlan()
      .then((plan) => setState({ plan, loading: false, error: '' }))
      .catch((err) => setState({ plan: null, loading: false, error: getErrorMessage(err) }));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const { plan, loading, error } = state;

  return (
    <PageContainer>
      <PageHeader
        title="My graduation plan"
        description="The graduation plan your advisor prepared and the Coordinator accepted."
      />
      {loading && <LoadingState variant="sections" />}
      {!loading && error && <ErrorState message={error} onRetry={load} />}
      {!loading && !error && !plan && (
        <EmptyState
          title="No accepted graduation plan yet"
          description="Your graduation plan appears here after the Coordinator accepts it."
        />
      )}
      {!loading && !error && plan && (
        <>
          <SectionCard icon={MapOutlinedIcon} title="Plan">
            <DetailsList
              items={[
                { label: 'Status', value: <StatusChip status="accepted" /> },
                { label: 'Advisor', value: plan.advisor ?? '—' },
                { label: 'Submitted on', value: date(plan.submittedAt) },
                { label: 'Accepted on', value: date(plan.acceptedAt) },
                { label: 'Accepted by', value: plan.acceptedBy ?? '—' },
                ...(plan.note ? [{ label: 'Coordinator’s note', value: plan.note }] : []),
                ...(plan.exitExamCourse
                  ? [{ label: 'Covered by an exit exam', value: plan.exitExamCourse }]
                  : []),
              ]}
            />
          </SectionCard>
          <SectionCard icon={DateRangeOutlinedIcon} title="Planned terms" flush>
            <DataTable
              columns={termColumns}
              rows={plan.terms}
              getRowId={(term) => term.order}
              emptyTitle="No terms in this plan"
              emptyDescription="Your advisor did not place any course in a term. Ask them if this looks wrong."
            />
          </SectionCard>
        </>
      )}
    </PageContainer>
  );
}
