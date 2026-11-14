import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Stack, Typography } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { getGraduationReview } from '../../api/graduationReviews';
import { DetailsList, PageContainer, PageHeader, SectionCard, StatusChip, LoadingState, ErrorState } from '../../ui';

export default function GraduationReviewDetailsPage() {
  const { id } = useParams();
  const [state, setState] = useState({ plan: null, loading: true, error: '' });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    getGraduationReview(id)
      .then((plan) => setState({ plan, loading: false, error: '' }))
      .catch((err) => setState({ plan: null, loading: false, error: getErrorMessage(err) }));
  }, [id]);

  useEffect(() => { load(); }, [load]);

  if (state.loading) return <PageContainer><LoadingState /></PageContainer>;
  if (state.error) return <PageContainer><ErrorState message={state.error} onRetry={load} /></PageContainer>;

  const { plan } = state;

  return (
    <PageContainer>
      <PageHeader
        title={`Graduation Plan: ${plan.student.studentId}`}
        description="Review the planned academic terms and history."
        meta={<StatusChip status={plan.status} />}
      />
      <Stack spacing={3}>
        <SectionCard title="Plan Details">
          <DetailsList items={[
            { label: 'Student', value: `${plan.student.user?.fullName || 'Unknown'} (${plan.student.studentId})` },
            { label: 'Advisor', value: plan.advisor?.fullName || 'Unknown' },
            { label: 'Last Updated', value: new Date(plan.updatedAt).toLocaleString() },
            { label: 'Submitted At', value: plan.submittedAt ? new Date(plan.submittedAt).toLocaleString() : 'Not submitted' },
          ]} />
        </SectionCard>
        
        <SectionCard title="Planned Terms">
          {plan.terms.length === 0 ? (
            <Typography variant="body2" color="text.secondary">No terms planned yet.</Typography>
          ) : (
            <Stack spacing={2}>
              {plan.terms.map((term) => (
                <DetailsList key={term.order} items={[
                  { label: `${term.season} Semester ${term.semester}`, value: term.courseCodes.join(', ') || 'No courses' },
                  { label: 'Total Hours', value: `${term.creditHours} hours` },
                ]} />
              ))}
            </Stack>
          )}
        </SectionCard>

        {plan.history.length > 0 && (
          <SectionCard title="History">
            <Stack spacing={1}>
              {plan.history.map((h, i) => (
                <Typography key={i} variant="body2">
                  <StatusChip status={h.status} sx={{ mr: 1 }} /> 
                  {new Date(h.at).toLocaleString()} {h.note ? `— ${h.note}` : ''}
                </Typography>
              ))}
            </Stack>
          </SectionCard>
        )}
      </Stack>
    </PageContainer>
  );
}