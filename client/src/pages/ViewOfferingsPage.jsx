import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import { Button, MenuItem, TextField } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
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
  useNotify,
} from '../ui';

export default function ViewOfferingsPage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [termsState, setTermsState] = useState({ loading: true, error: '', terms: [] });
  const [termId, setTermId] = useState('');
  const [listState, setListState] = useState({
    loading: false,
    error: '',
    offerings: [],
    meta: null,
  });
  const [page, setPage] = useState(1);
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
    setListState((current) => ({ ...current, loading: true, error: '' }));
    listOfferings({ term: termId, page })
      .then(({ offerings, meta }) => setListState({ loading: false, error: '', offerings, meta }))
      .catch((error) =>
        setListState({ loading: false, error: getErrorMessage(error), offerings: [], meta: null }),
      );
  }, [page, termId]);

  useEffect(() => {
    loadTerms();
  }, [loadTerms]);
  useEffect(() => {
    loadOfferings();
  }, [loadOfferings]);

  const selectOffering = useCallback((row) => {
    setSelectedId(row._id);
    setDetailState({ loading: true, error: '', offering: null });
    getOffering(row._id)
      .then((offering) => setDetailState({ loading: false, error: '', offering }))
      .catch((error) =>
        setDetailState({ loading: false, error: getErrorMessage(error), offering: null }),
      );
  }, []);

  function selectTerm(event) {
    setTermId(event.target.value);
    setPage(1);
    setSelectedId('');
    setDetailState({ loading: false, error: '', offering: null });
    setListState({ loading: Boolean(event.target.value), error: '', offerings: [], meta: null });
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
    setSelectedId('');
    setDetailState({ loading: false, error: '', offering: null });
    notify.success('Course offering deleted');
    loadOfferings();
  }

  async function removeSlot(slotId) {
    const offering = await deleteSlot(selectedId, slotId);
    acceptUpdated(offering, 'Teaching group deleted');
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
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Course offerings"
        description="Choose an academic term to review its published and draft offerings, details and teaching groups."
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
        description="The list updates when you choose an academic term."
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
          description="Select an offering to see every lecture, tutorial and lab group."
          flush
        >
          <DataTable
            columns={columns}
            rows={listState.offerings}
            loading={listState.loading}
            error={listState.error}
            onRetry={loadOfferings}
            meta={listState.meta}
            onPageChange={setPage}
            onRowClick={selectOffering}
            emptyTitle="No course offerings in this term"
            emptyDescription="Create an offering to add its teaching groups."
          />
        </SectionCard>
      )}
      {detailState.loading && <LoadingState variant="page" />}
      {detailState.error && (
        <ErrorState
          title="Could not load offering details"
          message={detailState.error}
          onRetry={() => selectedId && selectOffering({ _id: selectedId })}
        />
      )}
      {detailState.offering && (
        <SectionCard
          title="Offering details"
          description="Review the course, eligible students and system-calculated capacity for every group."
        >
          <OfferingDetails
            offering={detailState.offering}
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
              acceptUpdated(await updateSlot(selectedId, slotId, changes), 'Teaching group updated')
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
