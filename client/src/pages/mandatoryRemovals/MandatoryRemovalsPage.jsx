import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Stack, TextField, Typography } from '@mui/material';
import dayjs from 'dayjs';
import { listMandatoryRemovals } from '../../api/mandatoryRemovals';
import { getAdvisorDropdownData } from '../../api/advisor';
import { getErrorMessage } from '../../api/http';
import { reasonLabel } from '../../utils/mandatoryRemoval';
import {
  DataTable,
  FilterBar,
  InlineAlert,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
  recordCount,
} from '../../ui';

const EMPTY_FILTERS = { q: '', advisor: '', status: '', from: '', to: '' };
const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

// REQ-065: the Coordinator sees the mandatory-course removal requests the advisors sent, newest first, one page at a time.
// REQ-066: search by student ID, course code, or the advisor's name or GUC email (the server searches).
// REQ-067: filter by advisor, request status and submission date. Search, filters and page live in the URL.
export default function MandatoryRemovalsPage() {
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);
  const navigate = useNavigate();
  // REQ-068: a request opens from the list as it is shown now; Back returns to the same search and filters
  const openRequest = (request) => navigate(`/mandatory-removals/${request.id}`);
  const [advisorOptions, setAdvisorOptions] = useState([]);
  // `key` says which search the answer belongs to, so the page is loading while it differs from the current one
  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const [reloadKey, setReloadKey] = useState(0);

  // the advisors for the "Advisor" filter; if this fails the list still works
  useEffect(() => {
    let ignore = false;
    getAdvisorDropdownData()
      .then((data) => {
        if (ignore) return;
        setAdvisorOptions(
          (data?.advisors ?? [])
            .map((advisor) => ({ value: String(advisor._id), label: advisor.fullName }))
            .sort((a, b) => a.label.localeCompare(b.label)),
        );
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);

  const invalidRange = Boolean(values.from && values.to && values.to < values.from);
  const { q, advisor, status, from, to } = values;
  const params = useMemo(
    () => ({
      page,
      q: q.trim() || undefined,
      advisorId: advisor || undefined,
      status: status || undefined,
      dateFrom: from || undefined,
      dateTo: to || undefined,
    }),
    [page, q, advisor, status, from, to],
  );

  const requestKey = `${JSON.stringify(params)}#${reloadKey}`;

  useEffect(() => {
    if (invalidRange) return undefined; // the warning is shown instead, and nothing is asked
    let active = true;
    listMandatoryRemovals(params)
      .then((data) => {
        if (active) setResult({ key: requestKey, data, error: '' });
      })
      .catch((err) => {
        if (active) setResult({ key: requestKey, data: null, error: getErrorMessage(err) });
      });
    return () => {
      active = false;
    };
  }, [params, invalidRange, requestKey]);

  // an end date before the start date shows an empty table, without asking the server
  const answered = result.key === requestKey;
  const shown = invalidRange
    ? { loading: false, data: { items: [] }, error: '' }
    : {
        loading: !answered,
        data: answered ? result.data : null,
        error: answered ? result.error : '',
      };

  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (r) => `${r.student.fullName} (${r.student.studentId})`,
    },
    {
      key: 'course',
      header: 'Course',
      render: (r) => (
        <Stack spacing={0.25}>
          <Typography variant="body2">
            {r.courseName ? `${r.courseCode} - ${r.courseName}` : r.courseCode}
          </Typography>
          {r.term?.label && (
            <Typography variant="caption" color="text.secondary">
              {r.term.label}
            </Typography>
          )}
        </Stack>
      ),
    },
    { key: 'reason', header: 'Reason', render: (r) => reasonLabel(r.reason) },
    {
      key: 'advisor',
      header: 'Advisor',
      render: (r) => (
        <Stack spacing={0.25}>
          <Typography variant="body2">{r.advisor?.fullName ?? '-'}</Typography>
          {r.advisor?.email && (
            <Typography variant="caption" color="text.secondary">
              {r.advisor.email}
            </Typography>
          )}
        </Stack>
      ),
    },
    { key: 'status', header: 'Status', render: (r) => <StatusChip status={r.status} /> },
    {
      key: 'createdAt',
      header: 'Submitted',
      render: (r) => dayjs(r.createdAt).format('D MMM YYYY'),
    },
    {
      key: 'open',
      header: '',
      render: (r) => (
        <Button
          size="small"
          onClick={(event) => {
            event.stopPropagation(); // the row opens it too: one click, one step in the history
            openRequest(r);
          }}
        >
          Open
        </Button>
      ),
    },
  ];

  const filters = [
    {
      name: 'advisor',
      label: 'Advisor',
      value: advisor,
      onChange: (v) => setValue('advisor', v),
      options: advisorOptions,
      primary: true,
    },
    {
      name: 'status',
      label: 'Status',
      value: status,
      onChange: (v) => setValue('status', v),
      options: STATUS_OPTIONS,
      primary: true,
    },
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        count={recordCount({
          loading: shown.loading,
          meta: shown.data?.meta,
          rows: shown.data?.items,
          noun: 'request',
        })}
        title="Mandatory course removals"
        description="Requests from advisors to remove a mandatory course from an advising student's schedule."
      />
      <SectionCard>
        <Stack spacing={2}>
          <FilterBar
            search={{
              value: q,
              onChange: (v) => setValue('q', v),
              placeholder: 'Search by student ID, course code, or advisor name or GUC email',
            }}
            filters={filters}
            showReset={hasFilters}
            onReset={reset}
          />
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
            <TextField
              type="date"
              label="Submitted from"
              value={from}
              onChange={(event) => setValue('from', event.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: to || undefined } }}
              sx={{ minWidth: 170 }}
            />
            <TextField
              type="date"
              label="Submitted to"
              value={to}
              onChange={(event) => setValue('to', event.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: from || undefined } }}
              sx={{ minWidth: 170 }}
            />
          </Stack>
          {invalidRange && (
            <InlineAlert severity="warning">
              The end date is before the start date. Change one of them to see the requests.
            </InlineAlert>
          )}
          <DataTable
            fill
            columns={columns}
            rows={shown.loading ? [] : (shown.data?.items ?? [])}
            loading={shown.loading}
            error={shown.error}
            onRetry={() => setReloadKey((key) => key + 1)}
            meta={shown.data?.meta}
            onPageChange={setPage}
            onRowClick={openRequest}
            emptyTitle={hasFilters ? 'No requests match these filters' : 'No removal requests'}
            emptyDescription={
              hasFilters
                ? 'Change the search or filters, or clear them to see every request.'
                : 'Requests from advisors appear here after they ask to remove a mandatory course.'
            }
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
