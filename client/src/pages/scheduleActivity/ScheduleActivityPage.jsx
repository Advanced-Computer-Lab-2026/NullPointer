import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import FilterAltOffOutlinedIcon from '@mui/icons-material/FilterAltOffOutlined';
import dayjs from 'dayjs';
import { listScheduleActivity } from '../../api/scheduleActivity';
import { ROLE_LABELS } from '../../utils/constants';
import {
  DataTable,
  FilterBar,
  InlineAlert,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
} from '../../ui';
import useLoad from '../dashboard/useLoad';
import { ACTION_OPTIONS, endOfDayIso, isRangeInvalid, startOfDayIso } from './scheduleActivityOptions';

const EMPTY_FILTERS = { student: '', action: '', from: '', to: '' };
const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });

const columns = [
  {
    key: 'createdAt',
    header: 'Date and time',
    render: (row) => (
      <Box component="span" sx={mono}>
        {dayjs(row.createdAt).format('D MMM YYYY, HH:mm')}
      </Box>
    ),
  },
  {
    key: 'studentId',
    header: 'Student ID',
    render: (row) => (
      <Box component="span" sx={mono}>
        {row.student?.studentId ?? '-'}
      </Box>
    ),
  },
  { key: 'studentName', header: 'Student name', render: (row) => row.student?.fullName ?? '-' },
  { key: 'action', header: 'Action', render: (row) => <StatusChip status={row.action} /> },
  {
    key: 'version',
    header: 'Version',
    render: (row) => (
      <Box component="span" sx={mono}>
        {row.version != null ? `v${row.version}` : '-'}
      </Box>
    ),
  },
  {
    key: 'staff',
    header: 'Staff member',
    render: (row) => (
      <Box>
        <Typography variant="body2">{row.staffName || '-'}</Typography>
        {row.staffEmail && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {row.staffEmail}
          </Typography>
        )}
      </Box>
    ),
  },
  { key: 'staffRole', header: 'Role', render: (row) => ROLE_LABELS[row.staffRole] ?? row.staffRole ?? '-' },
  { key: 'reason', header: 'Reason', render: (row) => row.reason?.trim() || '-' },
];

// REQ-123: every time an advising schedule was processed or reopened. REQ-124: filter by action and date range.
// ?student=<id> (linked from a student's advising details) narrows the history to that student.
export default function ScheduleActivityPage() {
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);
  const rangeInvalid = isRangeInvalid(values.from, values.to);
  const params = {
    student: values.student || undefined,
    action: values.action || undefined,
    from: startOfDayIso(values.from),
    to: endOfDayIso(values.to),
    page,
  };
  // REQ-124: a range that ends before it starts is shown under "To" and never sent to the server
  const { data, loading, error, reload } = useLoad(() => listScheduleActivity(params), JSON.stringify(params), {
    skip: rangeInvalid,
  });

  const student = data?.student;
  const dateFields = (
    <>
      <TextField
        type="date"
        label="From"
        value={values.from}
        onChange={(event) => setValue('from', event.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ minWidth: 150 }}
      />
      <TextField
        type="date"
        label="To"
        value={values.to}
        onChange={(event) => setValue('to', event.target.value)}
        error={rangeInvalid}
        helperText={rangeInvalid ? 'Pick a date on or after the From date.' : undefined}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ minWidth: 150 }}
      />
    </>
  );

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Schedule activity"
        description="Every time an advising schedule was processed or reopened, recorded automatically."
      />
      <SectionCard title="History" description="Newest first. Filter by action or date range.">
        <Stack spacing={2}>
          {values.student && (
            <InlineAlert
              severity="info"
              action={
                <Button color="inherit" size="small" onClick={() => setValue('student', '')}>
                  Show all students
                </Button>
              }
            >
              {student
                ? `Showing the history of ${student.fullName} (${student.studentId})`
                : 'Showing the history of one student'}
            </InlineAlert>
          )}
          <FilterBar
            filters={[
              {
                name: 'action',
                label: 'Action',
                value: values.action,
                onChange: (v) => setValue('action', v),
                options: ACTION_OPTIONS,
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
            emptyTitle={hasFilters ? 'No activity matches these filters' : 'No schedule activity yet'}
            emptyDescription={
              hasFilters
                ? rangeInvalid
                  ? 'The To date is before the From date. Change one of them to see activity.'
                  : 'Try another action or date range, or clear the filters.'
                : 'Entries appear here when an advisor processes or reopens an advising schedule.'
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
