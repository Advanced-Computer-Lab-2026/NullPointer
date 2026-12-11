import { Stack, Typography } from '@mui/material';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import { getAdvisorMeetingLoad } from '../../api/advisorMeetingLoad';
import {
  DataTable,
  FilterBar,
  PageContainer,
  PageHeader,
  recordCount,
  SectionCard,
  useUrlListState,
} from '../../ui';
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

// Advisor office hours (recipe: list page): the number of meetings of each advisor, for the Coordinator, optionally
// between two dates.
export default function AdvisorMeetingLoadPage() {
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({
    from: '',
    to: '',
  });
  const { from, to } = values;
  const rangeInvalid = Boolean(from && to && from > to);
  const { data, loading, error, reload } = useRemoteData(
    () =>
      rangeInvalid
        ? null
        : getAdvisorMeetingLoad({ from: from || undefined, to: to || undefined, page }),
    `${from}|${to}|${page}`,
  );

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Advising meetings"
        description="The advisor meetings of each advisor. Pick dates to count only the meetings between them."
        count={recordCount({ loading, meta: data?.meta, rows: data?.items, noun: 'advisor' })}
      />
      <SectionCard icon={BarChartOutlinedIcon} title="Meetings per advisor">
        <Stack spacing={2}>
          <FilterBar
            onReset={reset}
            showReset={hasFilters}
            dateRange={{
              from: { label: 'From', value: from, onChange: (value) => setValue('from', value) },
              to: { label: 'To', value: to, onChange: (value) => setValue('to', value) },
              error: rangeInvalid ? 'Pick a date on or after the From date.' : undefined,
            }}
          />
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            loading={loading}
            error={error}
            onRetry={reload}
            meta={data?.meta ?? null}
            onPageChange={setPage}
            emptyTitle={rangeInvalid ? 'Check the dates' : 'No advisors'}
            emptyDescription={
              rangeInvalid
                ? 'The To date is before the From date. Change one of them or clear the filters.'
                : 'Advisors appear here once they are in the advising system.'
            }
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
