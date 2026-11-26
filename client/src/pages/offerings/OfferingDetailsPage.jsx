import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@mui/material';
import {
  addSlot,
  deleteOffering,
  deleteSlot,
  getOffering,
  setPublication,
  updateOffering,
  updateSlot,
} from '../../api/offerings';
import OfferingDetails from '../../components/OfferingDetails';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  useNotify,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';

const LIST_PATH = '/offerings/view';

// Loads the offering; one that does not exist (404) or a malformed id (400) resolves to null, so the page can say so
// without a Retry that would never work.
const fetchOffering = (id) =>
  getOffering(id).catch((err) => {
    if ([400, 404].includes(err.response?.status)) return null;
    throw err;
  });

// REQ-025 (edit the offering or a slot, add a slot), REQ-026 (delete the offering or a slot) and REQ-027 (publish or
// unpublish), recipe 4.2: one course offering on its own page, opened from the list (ViewOfferingsPage). Every change
// shows the offering the server returns; deleting the offering returns to the list.
export default function OfferingDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const { data, loading, error, reload } = useRemoteData(() => fetchOffering(id), id);
  // The offering as the last change returned it, until the page is opened again.
  const [changed, setChanged] = useState({ id: null, offering: null });

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (data === undefined || (loading && data?._id !== id))
    return (
      <LoadingState
        header={{ meta: 1, actions: 3 }}
        sections={[
          { kind: 'details', rows: 5 },
          { kind: 'details', rows: 3 },
        ]}
      />
    );

  if (data === null) {
    return (
      <PageContainer>
        <PageHeader
          title="Offering not found"
          description="This course offering does not exist any more, or the link is wrong."
        />
        <SectionCard>
          <EmptyState
            title="No offering here"
            description="It may have been deleted. Open an offering from the list instead."
            action={
              <Button variant="contained" onClick={() => navigate(LIST_PATH)}>
                Go to course offerings
              </Button>
            }
          />
        </SectionCard>
      </PageContainer>
    );
  }

  const offering = changed.id === id && changed.offering ? changed.offering : data;
  const name = `${offering.course?.code ?? ''} ${offering.course?.name ?? ''}`.trim();
  const show = (updated) => setChanged({ id, offering: updated });

  // REQ-026: deletes the whole offering, then goes back to the list it came from.
  async function handleDeleteOffering() {
    await deleteOffering(id);
    notify.success(`${name} was deleted.`);
    navigate(LIST_PATH);
  }

  // REQ-026: deletes one slot.
  async function handleDeleteSlot(slotId) {
    show(await deleteSlot(id, slotId));
    notify.success('The slot was deleted.');
  }

  // REQ-027: publishes or unpublishes the offering.
  async function handleSetPublication(isPublished) {
    show(await setPublication(id, isPublished));
    notify.success(`${name} was ${isPublished ? 'published' : 'unpublished'}.`);
  }

  // REQ-025: saves the instructors and eligible groups.
  async function handleUpdateOffering(changes) {
    show(await updateOffering(id, changes));
    notify.success(`${name} was updated.`);
  }

  // REQ-025: saves one slot.
  async function handleUpdateSlot(slotId, changes) {
    show(await updateSlot(id, slotId, changes));
    notify.success('The slot was updated.');
  }

  // REQ-025: adds a slot.
  async function handleAddSlot(slot) {
    show(await addSlot(id, slot));
    notify.success('The slot was added.');
  }

  return (
    <PageContainer maxWidth="xl">
      <OfferingDetails
        offering={offering}
        onDeleteOffering={handleDeleteOffering}
        onDeleteSlot={handleDeleteSlot}
        onSetPublication={handleSetPublication}
        onUpdateOffering={handleUpdateOffering}
        onUpdateSlot={handleUpdateSlot}
        onAddSlot={handleAddSlot}
      />
    </PageContainer>
  );
}
