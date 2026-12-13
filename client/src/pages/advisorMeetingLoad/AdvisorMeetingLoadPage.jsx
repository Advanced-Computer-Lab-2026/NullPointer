import { Typography } from '@mui/material';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import { getAdvisorMeetingLoad } from '../../api/advisorMeetingLoad';
import { DataTable, PageContainer, PageHeader, SectionCard, useUrlListState } from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';

const COUNT_COLUMNS = [
  { key: 'upcoming', header: 'Upcoming' },
  { key: 'attended', header: 'Attended' },
  { key: 'noShow', header: 'No-show' },
  { key: 'cancelled', header: 'Cancelled' },
  { key: 'total', header: 'Total' },
].map((column) => ({ ...column, align: 'right' }));

const columns = [
  {
    key: 'name',
    header: 'Advisor',
    render: (row) => (
      <>
        <Typography variant="body2">{row.name}</Typography>
        <Typography variant="body2" color="text.secondary">
          {row.email}
        </Typography>
      </>
    ),
  },
  ...COUNT_COLUMNS,
];

// Advisor office hours (recipe: list page): the number of meetings of each advisor, for the Coordinator.
export default function AdvisorMeetingLoadPage() {
  const { page, setPage } = useUrlListState({});
  const { data, loading, error, reload } = useRemoteData(
    () => getAdvisorMeetingLoad({ page }),
    `${page}`,
  );

  return (
    <PageContainer maxWidth="xl">
      <PageHeader title="Advising meetings" description="The advisor meetings of each advisor." />
      <SectionCard icon={BarChartOutlinedIcon} title="Meetings per advisor" flush>
        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          loading={loading}
          error={error}
          onRetry={reload}
          meta={data?.meta ?? null}
          onPageChange={setPage}
          emptyTitle="No advisors"
          emptyDescription="Advisors appear here once they are in the advising system."
        />
      </SectionCard>
    </PageContainer>
  );
}
