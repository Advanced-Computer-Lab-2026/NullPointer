import { useEffect, useState } from 'react';
import { Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import dayjs from 'dayjs';
import { friendlyError } from '../../utils/friendlyError';
import { getSwapTerms } from '../../api/swapDestinations';
import { completeSwapRequest, listEligibleSwapRequests } from '../../api/swapRequests';
import WeeklySchedule from '../../components/WeeklySchedule';
import { toScheduleSessions } from '../../utils/swapSessions';
import {
  ConfirmDialog,
  DataTable,
  DetailsList,
  EmptyState,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  useNotify,
  useUrlListState,
} from '../../ui';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';

// Formats a term as "YYYY/YYYY Season".
const termLabel = (term) => `${term.academicYear} ${term.season}`;

// Formats a date as "6 Nov 2026, 14:00" (UI_GUIDE copy rules).
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

// Lists group numbers as "1, 3".
const groupList = (groups) => (groups ?? []).join(', ');

// REQ-036: a normal student views the open swap requests they are eligible to complete. A request is listed only when
// the student's group is one of the requester's desired groups, with exactly the same courses and term, and both
// schedules are processed (the server decides). The requester's identity is never shown.
// REQ-037: the student can take a request; after a confirmation the two students swap groups and schedules.
export default function OpenSwapRequestsPage() {
  const notify = useNotify();
  const { values, page, setValue, setPage } = useUrlListState({ term: '' });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [taking, setTaking] = useState(false);

  const [termsVersion, setTermsVersion] = useState(0);
  const [termsResult, setTermsResult] = useState({ version: -1, terms: [], error: '' });
  const [listVersion, setListVersion] = useState(0);
  const [listResult, setListResult] = useState({ key: '', items: [], meta: null, error: '' });
  const [selection, setSelection] = useState({ key: '', id: '' });

  // Loads the terms in which the student has a schedule; a stale response is ignored after cleanup.
  useEffect(() => {
    let active = true;
    getSwapTerms()
      .then((terms) => {
        if (active) setTermsResult({ version: termsVersion, terms: terms ?? [], error: '' });
      })
      .catch((error) => {
        if (active)
          setTermsResult({ version: termsVersion, terms: [], error: friendlyError(error) });
      });
    return () => {
      active = false;
    };
  }, [termsVersion]);

  // Loading and the selected term are derived during render (no setState inside effects).
  const termsLoading = termsResult.version !== termsVersion;
  const terms = termsLoading ? [] : termsResult.terms;
  const term = terms.find((t) => t._id === values.term) ?? terms[0] ?? null;
  const listKey = term ? `${term._id}|${page}|${listVersion}` : '';

  // Loads one page of eligible requests for the selected term.
  useEffect(() => {
    if (!term) return undefined;
    let active = true;
    const key = `${term._id}|${page}|${listVersion}`;
    listEligibleSwapRequests({ term: term._id, page })
      .then(({ items, meta }) => {
        if (active) setListResult({ key, items: items ?? [], meta, error: '' });
      })
      .catch((error) => {
        if (active) setListResult({ key, items: [], meta: null, error: friendlyError(error) });
      });
    return () => {
      active = false;
    };
  }, [term, page, listVersion]);

  const listLoading = Boolean(listKey) && listResult.key !== listKey;
  const items = listLoading ? [] : listResult.items;
  // The selection belongs to one loaded page; a new page or term starts with nothing selected.
  const selected =
    selection.key === listKey ? (items.find((item) => item._id === selection.id) ?? null) : null;

  // REQ-037: takes the selected request. On success the student is in the requester's group, so the terms (with the
  // student's group) and the list are loaded again; on failure the list is reloaded, because the request may be gone.
  const takeRequest = async () => {
    setTaking(true);
    try {
      const result = await completeSwapRequest(selected._id);
      notify.success(
        `Swap completed. You are now in group ${result.newGroup}.${
          result.closedOwnRequest ? ' Your own swap request was closed.' : ''
        }`,
      );
      setTermsVersion((v) => v + 1);
    } catch (error) {
      notify.error(friendlyError(error));
    } finally {
      setTaking(false);
      setConfirmOpen(false);
      setSelection({ key: '', id: '' });
      setListVersion((v) => v + 1);
    }
  };

  const columns = [
    {
      key: 'group',
      header: "Requester's group",
      render: (row) => `Group ${row.requesterGroup.groupNumber}`,
    },
    {
      key: 'cohort',
      header: 'Major and semester',
      render: (row) =>
        row.requesterGroup.major
          ? `${row.requesterGroup.major}, semester ${row.requesterGroup.semester}`
          : '-',
    },
    { key: 'desired', header: 'Desired groups', render: (row) => groupList(row.desiredGroups) },
    { key: 'submitted', header: 'Submitted', render: (row) => formatDate(row.createdAt) },
    {
      key: 'details',
      header: 'Details',
      align: 'right',
      render: (row) => (
        <Button size="small" variant={row._id === selected?._id ? 'contained' : 'outlined'}>
          {row._id === selected?._id ? 'Viewing' : 'View schedule'}
        </Button>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Open swap requests"
        description="Swap requests from students in other groups that you could complete. Requesters stay anonymous."
      />

      {termsLoading && <LoadingState variant="sections" sections={['table']} />}

      {!termsLoading && termsResult.error && (
        <ErrorState
          title="Could not load your terms"
          message={termsResult.error}
          onRetry={() => setTermsVersion((v) => v + 1)}
        />
      )}

      {!termsLoading && !termsResult.error && terms.length === 0 && (
        <EmptyState
          title="No schedule yet"
          description="Open swap requests appear here once your Coordinator assigns you to a group."
        />
      )}

      {term && (
        <>
          <SectionCard icon={InboxOutlinedIcon}
            title="Requests you can take"
            description={`Your group: ${term.groupNumber} (${termLabel(term)}). Click a request, or View schedule, to see its group's complete schedule. You can take it from there.`}
          >
            <Stack spacing={2}>
              {/* A picker is only useful when the student has schedules in several terms (older ones). */}
              {terms.length > 1 && (
                <TextField
                  select
                  label="Term"
                  value={term._id}
                  onChange={(e) => setValue('term', e.target.value)}
                  sx={{ minWidth: 240, maxWidth: '100%', alignSelf: 'flex-start' }}
                >
                  {terms.map((t) => (
                    <MenuItem key={t._id} value={t._id}>
                      {termLabel(t)} (Group {t.groupNumber})
                    </MenuItem>
                  ))}
                </TextField>
              )}
              <DataTable
                columns={columns}
                rows={items}
                loading={listLoading}
                error={listLoading ? '' : listResult.error}
                onRetry={() => setListVersion((v) => v + 1)}
                meta={listLoading ? null : listResult.meta}
                onPageChange={setPage}
                onRowClick={(row) => setSelection({ key: listKey, id: row._id })}
                emptyTitle="No requests you can take"
                emptyDescription="A request appears here when your group is one of the groups another student asked for, you both have exactly the same courses, and both schedules are processed."
              />
            </Stack>
          </SectionCard>

          {selected && (
            <SectionCard icon={SwapHorizOutlinedIcon}
              title={`Group ${selected.requesterGroup.groupNumber} schedule`}
              description="The requester's current group and its complete weekly schedule. If you take this request, you move into this group."
              actions={
                <Stack direction="row" spacing={1}>
                  <Button onClick={() => setSelection({ key: '', id: '' })}>Close</Button>
                  <Button variant="contained" onClick={() => setConfirmOpen(true)}>
                    Take this request
                  </Button>
                </Stack>
              }
            >
              <Stack spacing={2}>
                <DetailsList
                  columns={3}
                  items={[
                    { label: "Requester's group", value: selected.requesterGroup.groupNumber },
                    { label: 'Desired groups', value: groupList(selected.desiredGroups) },
                    { label: 'Submitted', value: formatDate(selected.createdAt) },
                    { label: 'Courses', value: (selected.courseCodes ?? []).join(', ') },
                  ]}
                />
                {selected.requesterGroup.sessions.length > 0 ? (
                  <WeeklySchedule sessions={toScheduleSessions(selected.requesterGroup.sessions)} />
                ) : (
                  <Typography color="text.secondary">
                    This group has no sessions to show.
                  </Typography>
                )}
              </Stack>
            </SectionCard>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmOpen && Boolean(selected)}
        title="Take this swap request?"
        description={
          selected
            ? `You move from group ${term?.groupNumber} into group ${selected.requesterGroup.groupNumber} with its complete schedule, and the other student moves into your group. Your courses stay the same. If you have an open swap request of your own for this term, it is closed. This cannot be undone, and the other student is notified.`
            : ''
        }
        confirmLabel="Take request"
        loading={taking}
        onClose={() => setConfirmOpen(false)}
        onConfirm={takeRequest}
      />
    </PageContainer>
  );
}
