import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import { Button, MenuItem, Stack, TextField } from '@mui/material';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import OfferingDetails from '../components/OfferingDetails';
import { getErrorMessage } from '../api/http';
import {
  addSlot,
  deleteOffering,
  deleteSlot,
  getOffering,
  listOfferings,
  setPublication,
  updateOffering,
  updateSlot,
} from '../api/offerings';
import { getTerms } from '../api/terms';
import {
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useDebouncedValue,
  useNotify,
} from '../ui';

export default function ViewOfferingsPage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const listScrollY = useRef(0);
  // Each new list or detail request gets a number, so a slower older reply cannot overwrite a newer one.
  const listRequest = useRef(0);
  const detailRequest = useRef(0);
  const [termsState, setTermsState] = useState({ loading: true, error: '', terms: [] });
  const [termId, setTermId] = useState('');
  const [listState, setListState] = useState({
    loading: false,
    error: '',
    offerings: [],
    meta: null,
  });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  // The server searches the whole term, so results are not limited to the page on screen.
  const debouncedSearch = useDebouncedValue(search.trim());
  const [selectedId, setSelectedId] = useState('');
  const [detailState, setDetailState] = useState({ loading: false, error: '', offering: null });

  const loadTerms = useCallback(() => {
    setTermsState((current) => ({ ...current, loading: true, error: '' }));
    getTerms()
      .then((terms) => setTermsState({ loading: false, error: '', terms }))
      .catch((error) =>
        setTermsState({ loading: false, error: getErrorMessage(error), terms: [] }),
      );
  }, []);
  const loadOfferings = useCallback(() => {
    if (!termId) return;
    const request = ++listRequest.current;
    setListState((current) => ({ ...current, loading: true, error: '' }));
    listOfferings({ term: termId, page, search: debouncedSearch })
      .then(({ offerings, meta }) => {
        if (request === listRequest.current)
          setListState({ loading: false, error: '', offerings, meta });
      })
      .catch((error) => {
        if (request === listRequest.current)
          setListState({ loading: false, error: getErrorMessage(error), offerings: [], meta: null });
      });
  }, [debouncedSearch, page, termId]);
  useEffect(() => {
    loadTerms();
  }, [loadTerms]);
  useEffect(() => {
    loadOfferings();
  }, [loadOfferings]);

  function selectTerm(event) {
    listRequest.current += 1;
    setTermId(event.target.value);
    setPage(1);
    setSearch('');
    setListState({ loading: Boolean(event.target.value), error: '', offerings: [], meta: null });
  }
  function selectOffering(row) {
    listScrollY.current = window.scrollY;
    setSelectedId(row._id);
    setDetailState({ loading: true, error: '', offering: null });
    const request = ++detailRequest.current;
    getOffering(row._id)
      .then((offering) => {
        if (request === detailRequest.current)
          setDetailState({ loading: false, error: '', offering });
      })
      .catch((error) => {
        if (request === detailRequest.current)
          setDetailState({ loading: false, error: getErrorMessage(error), offering: null });
      });
  }
  function backToList() {
    detailRequest.current += 1;
    setSelectedId('');
    setDetailState({ loading: false, error: '', offering: null });
    requestAnimationFrame(() => window.scrollTo({ top: listScrollY.current, behavior: 'auto' }));
  }
  function acceptUpdated(offering, message) {
    setDetailState({ loading: false, error: '', offering });
    setListState((current) => ({
      ...current,
      offerings: current.offerings.map((item) => (item._id === offering._id ? offering : item)),
    }));
    notify.success(message);
  }
  async function removeOffering() {
    await deleteOffering(selectedId);
    notify.success('Course offering deleted');
    backToList();
    loadOfferings();
  }
  async function removeSlot(slotId) {
    acceptUpdated(await deleteSlot(selectedId, slotId), 'Teaching group deleted');
  }

  if (selectedId) {
    const offering = detailState.offering;
    return (
      <PageContainer maxWidth="xl">
        <PageHeader
          title={
            offering
              ? `${offering.course?.code ?? ''} — ${offering.course?.name ?? 'Course offering'}`
              : 'Course offering'
          }
          description="Review the course, eligibility and every lecture, tutorial and lab group."
          actions={
            <Button startIcon={<ArrowBackOutlinedIcon />} onClick={backToList}>
              Back to offerings
            </Button>
          }
        />
        {detailState.loading && <LoadingState variant="page" />}
        {detailState.error && (
          <ErrorState
            title="Could not load offering details"
            message={detailState.error}
            onRetry={() => selectOffering({ _id: selectedId })}
          />
        )}
        {offering && (
          <SectionCard
            title="Offering details"
            description="Assigned students and remaining capacity are calculated by the system."
          >
            <OfferingDetails
              offering={offering}
              onDeleteOffering={removeOffering}
              onDeleteSlot={removeSlot}
              onSetPublication={async (isPublished) =>
                acceptUpdated(
                  await setPublication(selectedId, isPublished),
                  isPublished ? 'Offering published' : 'Offering unpublished',
                )
              }
              onUpdateOffering={async (changes) =>
                acceptUpdated(await updateOffering(selectedId, changes), 'Offering updated')
              }
              onUpdateSlot={async (slotId, changes) =>
                acceptUpdated(
                  await updateSlot(selectedId, slotId, changes),
                  'Teaching group updated',
                )
              }
              onAddSlot={async (slot) =>
                acceptUpdated(await addSlot(selectedId, slot), 'Teaching group added')
              }
            />
          </SectionCard>
        )}
      </PageContainer>
    );
  }

  const columns = [
    {
      key: 'course',
      header: 'Course',
      render: (row) => `${row.course?.code ?? '-'} — ${row.course?.name ?? '-'}`,
    },
    {
      key: 'instructors',
      header: 'Instructors',
      render: (row) => row.instructors?.join(', ') || '-',
    },
    {
      key: 'slots',
      header: 'Teaching groups',
      render: (row) => row.slots?.length ?? 0,
      align: 'right',
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusChip
          status={row.isPublished ? 'published' : 'draft'}
          label={row.isPublished ? 'Published' : 'Unpublished'}
        />
      ),
    },
    {
      key: 'open',
      header: 'Details',
      align: 'right',
      // A real button, so keyboard and screen-reader users can open a row too.
      render: (row) => (
        <Button
          size="small"
          aria-label={`View details for ${row.course?.code ?? 'this offering'}`}
          onClick={(event) => {
            event.stopPropagation();
            selectOffering(row);
          }}
        >
          View
        </Button>
      ),
    },
  ];
  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Course offerings"
        description="Choose a term, then search and open an offering to inspect its teaching groups."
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
      <SectionCard
        title="Choose a term"
        description="The course-offering list updates when you choose an academic term."
      >
        {termsState.loading ? (
          <LoadingState />
        ) : termsState.error ? (
          <ErrorState
            title="Could not load academic terms"
            message={termsState.error}
            onRetry={loadTerms}
          />
        ) : termsState.terms.length === 0 ? (
          <EmptyState
            title="No academic terms available"
            description="Create an academic term before viewing its course offerings."
          />
        ) : (
          <TextField select label="Academic term" value={termId} onChange={selectTerm} fullWidth>
            {termsState.terms.map((term) => (
              <MenuItem key={term._id} value={term._id}>
                {term.academicYear} — {term.season}
              </MenuItem>
            ))}
          </TextField>
        )}
      </SectionCard>
      {termId && (
        <SectionCard
          title="Offerings in this term"
          description="Search by course code or name, then select a row to open its full details."
          flush
        >
          <Stack spacing={2}>
            <TextField
              label="Search courses"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="For example, CSEN 102 or Database Systems"
              fullWidth
            />
            <DataTable
              columns={columns}
              rows={listState.offerings}
              loading={listState.loading}
              error={listState.error}
              onRetry={loadOfferings}
              meta={listState.meta}
              onPageChange={setPage}
              onRowClick={selectOffering}
              emptyTitle={
                debouncedSearch ? 'No matching course offerings' : 'No course offerings in this term'
              }
              emptyDescription={
                debouncedSearch
                  ? 'Try another course code or name.'
                  : 'Create an offering to add its teaching groups.'
              }
            />
          </Stack>
        </SectionCard>
      )}
    </PageContainer>
  );
}
