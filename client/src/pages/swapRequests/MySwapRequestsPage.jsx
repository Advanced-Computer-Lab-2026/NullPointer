import { useEffect, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Stack } from '@mui/material';
import dayjs from 'dayjs';
import { listMySwapRequests } from '../../api/swapRequests';
import { friendlyError } from '../../utils/friendlyError';
import {
  DataTable,
  DetailsList,
  ErrorState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
} from '../../ui';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';

// Formats a date as "6 Nov 2026, 14:00" (UI_GUIDE copy rules).
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

// Formats a term as "YYYY/YYYY Season".
const termLabel = (term) => (term?.academicYear ? `${term.academicYear} ${term.season}` : '-');

// Lists group numbers as "2, 3".
const groupList = (groups) => (groups ?? []).join(', ');

// Says whether the student submitted the request or completed it for another student.
const roleText = (role) => (role === 'completer' ? 'You completed it' : 'You submitted it');

// Capitalises a status for the history line: "open" -> "Open".
const statusWord = (status) => (status ? status.charAt(0).toUpperCase() + status.slice(1) : '-');

// The date row of the details: until when an open request stays open, or when it was completed, withdrawn or
// expired (the history entry of its final status; the deadline for an expired request without one).
function closingDate(request) {
  const finalEntry = [...(request.history ?? [])]
    .reverse()
    .find((entry) => entry.status === request.status);
  switch (request.status) {
    case 'open':
      return { label: 'Open until', value: request.swapDeadline };
    case 'completed':
      return { label: 'Completed on', value: request.completedAt ?? finalEntry?.at };
    case 'withdrawn':
      return { label: 'Withdrawn on', value: finalEntry?.at };
    case 'expired':
      return { label: 'Expired on', value: finalEntry?.at ?? request.swapDeadline };
    default:
      return { label: 'Date', value: null };
  }
}

// One sentence about what the request means for the student now.
function outcomeText(request) {
  if (request.role === 'completer') {
    return `You took this request and moved into group ${request.fromGroup}.`;
  }
  switch (request.status) {
    case 'open':
      return 'Waiting for a student in one of your desired groups to complete it.';
    case 'completed':
      return 'A student completed it, and your whole schedule was swapped with theirs.';
    case 'withdrawn':
      return 'You withdrew it. Nobody can complete it any more.';
    case 'expired':
      return 'The swap deadline passed before anyone completed it.';
    default:
      return '';
  }
}

// REQ-038: a normal student views the whole-schedule swap requests they submitted, and the ones they completed for
// another student, with the group details and the statuses (Open, Completed, Withdrawn, Expired). The other student's
// identity is never shown.
export default function MySwapRequestsPage() {
  const { page, setPage } = useUrlListState({});
  const [listVersion, setListVersion] = useState(0);
  const [listResult, setListResult] = useState({ key: '', items: [], meta: null, error: '' });
  const [selectedId, setSelectedId] = useState('');
  // Counts the row clicks, so a click slides to the details even when the same request is already open.
  const [scrollTick, setScrollTick] = useState(0);
  const detailsRef = useRef(null);

  // Loads one page of my requests; a stale response is ignored after cleanup.
  useEffect(() => {
    let active = true;
    const key = `${page}|${listVersion}`;
    listMySwapRequests({ page })
      .then(({ items, meta }) => {
        if (active) setListResult({ key, items: items ?? [], meta, error: '' });
      })
      .catch((error) => {
        if (active) setListResult({ key, items: [], meta: null, error: friendlyError(error) });
      });
    return () => {
      active = false;
    };
  }, [page, listVersion]);

  // A click on a request slides the page down to its details card.
  useEffect(() => {
    if (scrollTick === 0) return;
    detailsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [scrollTick]);

  // Loading and the selection are derived during render (no setState inside effects).
  const listKey = `${page}|${listVersion}`;
  const listLoading = listResult.key !== listKey;
  const items = listLoading ? [] : listResult.items;
  const selected = items.find((item) => item._id === selectedId) ?? null;

  const columns = [
    { key: 'term', header: 'Term', render: (row) => termLabel(row.term) },
    { key: 'role', header: 'Your part', render: (row) => roleText(row.role) },
    { key: 'from', header: 'From group', render: (row) => row.fromGroup },
    { key: 'desired', header: 'Desired groups', render: (row) => groupList(row.desiredGroups) },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    { key: 'submitted', header: 'Submitted', render: (row) => formatDate(row.createdAt) },
    {
      key: 'details',
      header: 'Details',
      align: 'right',
      render: (row) => (
        <Button size="small" variant={row._id === selectedId ? 'contained' : 'outlined'}>
          {row._id === selectedId ? 'Viewing' : 'View details'}
        </Button>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="My swap requests"
        description="The whole-schedule swap requests you submitted or completed, with their groups and statuses."
        actions={
          <Button component={RouterLink} to="/swap-requests/new" variant="contained">
            Request a swap
          </Button>
        }
      />

      <SectionCard icon={ListAltOutlinedIcon}
        title="Requests"
        description="Click a request, or View details, to see its group details and status history."
      >
        {!listLoading && listResult.error ? (
          <ErrorState
            title="Could not load your swap requests"
            message={listResult.error}
            onRetry={() => setListVersion((v) => v + 1)}
          />
        ) : (
          <DataTable
            columns={columns}
            rows={items}
            loading={listLoading}
            meta={listLoading ? null : listResult.meta}
            onPageChange={setPage}
            onRowClick={(row) => {
              setSelectedId(row._id);
              setScrollTick((t) => t + 1);
            }}
            emptyTitle="No swap requests yet"
            emptyDescription="Requests you submit, and requests you complete for other students, appear here with their statuses."
            emptyAction={
              <Button component={RouterLink} to="/swap-requests/new" variant="outlined">
                Request a swap
              </Button>
            }
          />
        )}
      </SectionCard>

      {selected && (
        <Box ref={detailsRef} sx={{ scrollMarginTop: 2 }}>
          <SectionCard icon={SwapHorizOutlinedIcon}
            title={`${termLabel(selected.term)} swap request`}
            description={outcomeText(selected)}
            actions={<Button onClick={() => setSelectedId('')}>Close</Button>}
          >
            <Stack spacing={2}>
              <DetailsList
                columns={3}
                items={[
                  { label: 'Status', value: <StatusChip status={selected.status} /> },
                  { label: 'Your part', value: roleText(selected.role) },
                  { label: 'Term', value: termLabel(selected.term) },
                  { label: 'From group', value: selected.fromGroup },
                  { label: 'Desired groups', value: groupList(selected.desiredGroups) },
                  { label: 'Your current group', value: selected.currentGroup },
                  { label: 'Courses', value: (selected.courseCodes ?? []).join(', ') },
                  { label: 'Submitted', value: formatDate(selected.createdAt) },
                  {
                    label: closingDate(selected).label,
                    value: formatDate(closingDate(selected).value),
                  },
                  {
                    label: 'Status history',
                    value: (selected.history ?? [])
                      .map((entry) => `${statusWord(entry.status)} ${formatDate(entry.at)}`)
                      .join(', then '),
                  },
                ]}
              />
            </Stack>
          </SectionCard>
        </Box>
      )}
    </PageContainer>
  );
}
