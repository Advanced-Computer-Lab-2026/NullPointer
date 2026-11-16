import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import FilterAltOffOutlinedIcon from '@mui/icons-material/FilterAltOffOutlined';
import { listFinancialRecords } from '../../api/financialRecords';
import { DataTable, FilterBar, PageContainer, PageHeader, SectionCard, StatusChip, useUrlListState } from '../../ui';
import useLoad from '../dashboard/useLoad';
import { formatDate, formatMoney } from '../myExtraHours/format';
import {
  OPTION_OPTIONS,
  STATUS_OPTIONS,
  endOfDayIso,
  isRangeInvalid,
  methodLabel,
  knownValue,
  optionLabel,
  referenceTypeLabel,
  searchParam,
  startOfDayIso,
} from './financialRecordsOptions';

const EMPTY_FILTERS = { q: '', option: '', status: '', from: '', to: '' };
const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });

// A main line with an optional smaller secondary line under it.
function TwoLines({ main, secondary, monoMain = false, monoSecondary = false }) {
  return (
    <Box>
      <Typography variant="body2" sx={monoMain ? mono : undefined}>
        {main}
      </Typography>
      {secondary && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={[{ display: 'block' }, monoSecondary ? mono : {}]}
        >
          {secondary}
        </Typography>
      )}
    </Box>
  );
}

const columns = [
  { key: 'relevantDate', header: 'Date', render: (row) => formatDate(row.relevantDate) },
  {
    key: 'student',
    header: 'Student',
    render: (row) => <TwoLines main={row.student?.fullName ?? '-'} secondary={row.student?.studentId ?? '-'} monoSecondary />,
  },
  {
    key: 'request',
    header: 'Request',
    render: (row) => (
      <TwoLines
        main={row.request?.code ?? '-'}
        monoMain={Boolean(row.request?.code)}
        secondary={row.request?.totalHours ? `${row.request.totalHours} h` : undefined}
      />
    ),
  },
  { key: 'amount', header: 'Amount', align: 'right', render: (row) => formatMoney(row.amount) },
  {
    key: 'option',
    header: 'Settlement option',
    render: (row) => <TwoLines main={optionLabel(row.option)} secondary={methodLabel(row.method)} />,
  },
  {
    key: 'reference',
    header: 'Reference',
    render: (row) =>
      row.reference ? (
        <TwoLines main={row.reference} monoMain secondary={referenceTypeLabel(row.referenceType)} />
      ) : (
        '-'
      ),
  },
  { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
];

// REQ-098: every payment and deferred charge of an approved extra-hours request. REQ-099: search by student ID, request
// ID or reference. REQ-100: filter by date range, settlement option and status.
// From and To side by side. FilterBar keeps its actions on one line, so on a phone the two dates share the full
// width as two equal columns instead of pushing past the edge; from the sm breakpoint they keep their natural width.
const DATE_FIELDS_SX = {
  display: 'grid',
  gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(2, minmax(150px, auto))' },
  gap: 1,
  width: { xs: '100%', sm: 'auto' },
  minWidth: 0,
};
const DATE_FIELD_SX = { minWidth: 0, '& input': { minWidth: 0 } };

export default function FinancialRecordsPage() {
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);
  const rangeInvalid = isRangeInvalid(values.from, values.to);
  const params = {
    q: searchParam(values.q),
    option: knownValue(values.option, OPTION_OPTIONS),
    status: knownValue(values.status, STATUS_OPTIONS),
    from: startOfDayIso(values.from),
    to: endOfDayIso(values.to),
    page,
  };
  // REQ-100: a range that ends before it starts is shown under "To" and never sent to the server
  const { data, loading, error, reload } = useLoad(() => listFinancialRecords(params), JSON.stringify(params), {
    skip: rangeInvalid,
  });

  const dateFields = (
    <Box sx={DATE_FIELDS_SX}>
      <TextField
        type="date"
        label="From"
        value={values.from}
        onChange={(event) => setValue('from', event.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={DATE_FIELD_SX}
      />
      <TextField
        type="date"
        label="To"
        value={values.to}
        onChange={(event) => setValue('to', event.target.value)}
        error={rangeInvalid}
        helperText={rangeInvalid ? 'Pick a date on or after the From date.' : undefined}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={DATE_FIELD_SX}
      />
    </Box>
  );

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Financial records"
        description="Payments and deferred charges of approved extra-hours requests, with their settlement status."
      />
      <SectionCard title="Records" description="Newest first. Search or filter by date, settlement option and status.">
        <Stack spacing={2}>
          <FilterBar
            search={{
              value: values.q,
              onChange: (v) => setValue('q', v),
              placeholder: 'Search by student ID, request ID or reference',
            }}
            filters={[
              {
                name: 'option',
                label: 'Settlement option',
                value: values.option,
                onChange: (v) => setValue('option', v),
                options: OPTION_OPTIONS,
              },
              {
                name: 'status',
                label: 'Status',
                value: values.status,
                onChange: (v) => setValue('status', v),
                options: STATUS_OPTIONS,
              },
            ]}
            showReset={hasFilters}
            onReset={reset}
            actions={dateFields}
          />
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            loading={loading}
            error={error}
            onRetry={reload}
            meta={data?.meta}
            onPageChange={setPage}
            emptyTitle={hasFilters ? 'No records match these filters' : 'No financial records yet'}
            emptyDescription={
              hasFilters
                ? rangeInvalid
                  ? 'The To date is before the From date. Change one of them to see records.'
                  : 'Try another search, option, status or date range, or clear the filters.'
                : 'Records appear when an advising student pays or defers an approved extra-hours request.'
            }
            emptyAction={
              hasFilters ? (
                <Button startIcon={<FilterAltOffOutlinedIcon />} onClick={reset}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
