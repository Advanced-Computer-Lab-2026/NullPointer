import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { getGraduationReview } from '../../api/graduationReviews';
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
  const [state, setState] = useState({ plan: null, loading: true, error: '' });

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
        <LoadingState />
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

  return (
    <PageContainer>
      <PageHeader
        title={`Graduation plan of ${plan.student?.user?.fullName ?? plan.student?.studentId ?? 'student'}`}
        description="The planned terms of this submitted plan and every change to its status."
        meta={<StatusChip status={plan.status} />}
      />
      <SectionCard title="Plan details">
        <DetailsList
          items={[
            { label: 'Student', value: plan.student?.user?.fullName },
            { label: 'Student ID', value: plan.student?.studentId },
            { label: 'Advisor', value: plan.advisor?.fullName },
            { label: 'Submitted', value: formatDate(plan.submittedAt) },
            { label: 'Last updated', value: formatDate(plan.updatedAt) },
            { label: 'Response note', value: plan.responseNote },
          ]}
        />
      </SectionCard>
      <SectionCard title="Planned terms">
        <DataTable
          columns={TERM_COLUMNS}
          rows={plan.terms}
          getRowId={(term) => term.order}
          emptyTitle="No terms planned"
          emptyDescription="This plan has no courses placed in a term."
        />
      </SectionCard>
      <SectionCard title="History">
        <DataTable
          columns={HISTORY_COLUMNS}
          rows={plan.history}
          getRowId={(entry) => `${entry.status}-${entry.at}`}
          emptyTitle="No history yet"
          emptyDescription="Changes to the plan's status will show here."
        />
      </SectionCard>
    </PageContainer>
  );
}
