import { useState } from 'react';
import { Box, Button, Stack, TextField, Tooltip, Typography } from '@mui/material';
import FilterAltOffOutlinedIcon from '@mui/icons-material/FilterAltOffOutlined';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import dayjs from 'dayjs';
import { exportScheduleActivity, listScheduleActivity } from '../../api/scheduleActivity';
import { getErrorMessage } from '../../api/http';
import { ROLE_LABELS } from '../../utils/constants';
import {
  DataTable,
  FilterBar,
  InlineAlert,
  PageContainer,
  PageHeader,
  StatusChip,
  useNotify,
  useUrlListState,
  recordCount,
} from '../../ui';
import useLoad from '../dashboard/useLoad';
import {
  ACTION_OPTIONS,
  EXPORT_ROW_LIMIT,
  buildFilterParams,
  isRangeInvalid,
  saveBlob,
} from './scheduleActivityOptions';

const EMPTY_FILTERS = { q: '', student: '', action: '', from: '', to: '' };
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
  {
    key: 'staffRole',
    header: 'Role',
    render: (row) => ROLE_LABELS[row.staffRole] ?? row.staffRole ?? '-',
  },
  { key: 'reason', header: 'Reason', render: (row) => row.reason?.trim() || '-' },
];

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

// REQ-123: every time an advising schedule was processed or reopened. REQ-124: filter by action and date range.
// ?student=<id> (linked from a student's advising details) narrows the history to that student.
// REQ-125: search by student ID, staff name or GUC email. REQ-126: export what is displayed (all pages) as CSV.
export default function ScheduleActivityPage() {
  const notify = useNotify();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);
  const [exporting, setExporting] = useState(false);
  const rangeInvalid = isRangeInvalid(values.from, values.to);
  const filterParams = buildFilterParams(values);
  const params = { ...filterParams, page };
  // REQ-124: a range that ends before it starts is shown under "To" and never sent to the server
  const { data, loading, error, reload } = useLoad(
    () => listScheduleActivity(params),
    JSON.stringify(params),
    {
      skip: rangeInvalid,
    },
  );

  const handleExport = async () => {
    setExporting(true);
    try {
      const { blob, fileName } = await exportScheduleActivity(filterParams);
      saveBlob(blob, fileName);
      const total = data?.meta?.total ?? 0;
      if (total > EXPORT_ROW_LIMIT) {
        notify.warning(
          `Exported the newest ${EXPORT_ROW_LIMIT.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} entries. Narrow the filters to export the rest.`,
        );
      } else {
        notify.success('Schedule activity exported');
      }
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };
  const nothingToExport =
    !rangeInvalid && !loading && !error && (data?.meta?.total ?? data?.items?.length ?? 0) === 0;
  const exportButton = (
    <Button
      variant="contained"
      startIcon={<DownloadOutlinedIcon />}
      onClick={handleExport}
      loading={exporting}
      disabled={rangeInvalid || loading || nothingToExport}
    >
      Export CSV
    </Button>
  );

  const student = data?.student;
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
        count={recordCount({
          loading,
          meta: data?.meta,
          rows: data?.items,
          noun: 'change',
        })}
        title="Schedule activity"
        description="Every time an advising schedule was processed or reopened, recorded automatically."
        actions={
          nothingToExport ? (
            <Tooltip title="Nothing to export">
              <span>{exportButton}</span>
            </Tooltip>
          ) : (
            exportButton
          )
        }
      />
      {/* One section only, so no numbered section header (UI revamp): the content follows the page title. */}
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
          search={{
            value: values.q,
            onChange: (v) => setValue('q', v),
            placeholder: 'Search by student ID, staff name or email',
          }}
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
          fill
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
                : 'Try another search, action or date range, or clear the filters.'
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
    </PageContainer>
  );
}
