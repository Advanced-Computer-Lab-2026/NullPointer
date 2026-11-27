import { useEffect } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button, Stack, TextField } from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import { getTerms } from '../api/terms';
import { listOfferings } from '../api/offerings';
import {
  DataTable,
  EmptyState,
  InlineAlert,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useDebouncedValue,
  useUrlListState,
  recordCount,
} from '../ui';
import useRemoteData from './extraHours/useRemoteData';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';

const PAGE_SIZE = 10;
const termName = (term) => (term ? `${term.academicYear} — ${term.season}` : '');

// The last term and page this list showed, kept for the browser tab so that Back from an offering (which returns to
// /offerings/view without the query) shows the same list again. Storage may be blocked, so every access is guarded.
const LAST_LIST = 'offerings-view:last-list';
const readLastList = () => {
  try {
    return window.sessionStorage.getItem(LAST_LIST) ?? '';
  } catch {
    return '';
  }
};
const rememberList = (search) => {
  try {
    if (search) window.sessionStorage.setItem(LAST_LIST, search);
    else window.sessionStorage.removeItem(LAST_LIST);
  } catch {
    // the list still works, it just starts empty next time
  }
};

// Browse persisted offerings by a readable academic-term selector (recipe 4.1, list). The term and page live in the
// URL (?term=...&q=...&page=2); the search runs on the server over the whole term, not just the page on screen.
// Opening an offering goes to its own page (/offerings/view/:id, OfferingDetailsPage), where
// REQ-025 edit, REQ-026 delete and REQ-027 publish run.
export default function ViewOfferingsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { values, page, setValue, setPage } = useUrlListState({ term: '', q: '' });
  const termId = values.term;
  const search = useDebouncedValue(values.q.trim());

  const terms = useRemoteData(getTerms, 'terms');
  const list = useRemoteData(
    () => (termId ? listOfferings({ term: termId, page, limit: PAGE_SIZE, search }) : null),
    `${termId}|${page}|${search}`,
  );

  // Remember the list the user is looking at (only when a term is chosen).
  useEffect(() => {
    if (termId) rememberList(location.search);
  }, [termId, location.search]);

  // Back from an offering lands here without a query: show the list the user left.
  const remembered = !location.search ? readLastList() : '';
  if (remembered) return <Navigate to={`/offerings/view${remembered}`} replace />;

  const termList = terms.data ?? [];
  const termsLoading = terms.loading && !terms.data;
  const selectedTerm = termList.find((term) => term._id === termId);
  const offerings = list.data?.offerings ?? [];
  const meta = list.data?.meta;

  const selectTerm = (event) => {
    if (!event.target.value) rememberList('');
    setValue('term', event.target.value);
  };
  const open = (item) => navigate(`/offerings/view/${item._id}`);

  const columns = [
    { key: 'code', header: 'Course', render: (item) => item.course?.code ?? '-' },
    { key: 'name', header: 'Name', render: (item) => item.course?.name ?? '-' },
    {
      key: 'instructors',
      header: 'Instructors',
      render: (item) => (item.instructors ?? []).join(', ') || 'None assigned',
    },
    {
      key: 'slots',
      header: 'Slots',
      align: 'right',
      render: (item) => (item.slots ?? []).length,
    },
    {
      key: 'status',
      header: 'Status',
      render: (item) => <StatusChip status={item.isPublished ? 'published' : 'unpublished'} />,
    },
    {
      key: 'view',
      header: '',
      align: 'right',
      render: (item) => (
        <Button
          size="small"
          variant="outlined"
          aria-label={`View details for ${item.course?.code}`}
          onClick={(event) => {
            event.stopPropagation();
            open(item);
          }}
        >
          View details
        </Button>
      ),
    },
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        count={recordCount({
          loading: list.loading || !selectedTerm,
          meta: meta,
          rows: offerings,
          noun: 'offering',
        })}
        title="Course offerings"
        description="Choose an academic term to see its offerings, then open one to edit, publish or delete it."
        actions={
          <Button
            variant="contained"
            startIcon={<AddOutlinedIcon />}
            onClick={() => navigate('/offerings')}
          >
            Create offering
          </Button>
        }
      />

      <SectionCard icon={EventOutlinedIcon}
        title="Academic term"
        description="Published and unpublished offerings are both listed."
      >
        <Stack spacing={2}>
          {terms.error && (
            <InlineAlert
              severity="error"
              title="Could not load the academic terms"
              action={<Button onClick={terms.reload}>Retry</Button>}
            >
              {terms.error}
            </InlineAlert>
          )}
          <TextField
            select
            fullWidth
            label="Academic term"
            value={termId}
            onChange={selectTerm}
            disabled={termsLoading || Boolean(terms.error) || termList.length === 0}
            helperText={termsLoading ? 'Loading academic terms…' : undefined}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          >
            <option value="">Select an academic term</option>
            {termList.map(
              // Label real stored terms with their academic identity, never a manual ID input.
              (term) => (
                <option key={term._id} value={term._id}>
                  {termName(term)}
                </option>
              ),
            )}
          </TextField>
          {!termsLoading && !terms.error && termList.length === 0 && (
            <InlineAlert severity="info">
              No academic terms are available. Create a term first.
            </InlineAlert>
          )}
        </Stack>
      </SectionCard>

      <SectionCard icon={MenuBookOutlinedIcon}
        title={selectedTerm ? `Offerings in ${termName(selectedTerm)}` : 'Offerings'}
        description={
          meta && !list.loading
            ? `${meta.total} offering${meta.total === 1 ? '' : 's'} ${search ? 'match your search' : 'in this term'}. Open one to manage it.`
            : 'Choose a term above to see its offerings.'
        }
        actions={
          termId && (
            <Button
              startIcon={<RefreshOutlinedIcon />}
              onClick={list.reload}
              disabled={list.loading}
            >
              Refresh
            </Button>
          )
        }
        flush
      >
        {termId ? (
          <>
            <Stack sx={{ px: 2, pt: 2 }}>
              <TextField
                label="Search courses"
                value={values.q}
                onChange={(event) => setValue('q', event.target.value)}
                placeholder="For example, CSEN 102 or Database Systems"
                fullWidth
              />
            </Stack>
            <DataTable
              fill
              columns={columns}
              rows={list.loading ? [] : offerings}
              loading={list.loading}
              error={list.error}
              onRetry={list.reload}
              meta={list.loading ? undefined : meta}
              onPageChange={setPage}
              onRowClick={open}
              emptyTitle={search ? 'No matching offerings' : 'No offerings in this term'}
              emptyDescription={
                search
                  ? 'Try another course code or name.'
                  : 'Create an offering for this term, or choose another term.'
              }
            />
          </>
        ) : (
          <EmptyState
            title="Choose an academic term"
            description="The term's published and unpublished offerings appear here."
          />
        )}
      </SectionCard>
    </PageContainer>
  );
}
