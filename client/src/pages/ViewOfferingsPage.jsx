import { useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, Paper, Stack, TextField, Typography } from '@mui/material';
import { getTerms } from '../api/terms';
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
import { getErrorMessage } from '../api/http';
import OfferingDetails from '../components/OfferingDetails';

// Browse persisted offerings by a readable academic-term selector, then inspect one offering.
export default function ViewOfferingsPage() {
  const [terms, setTerms] = useState([]);
  const [termsLoading, setTermsLoading] = useState(true);
  const [termsError, setTermsError] = useState('');
  const [termsAttempt, setTermsAttempt] = useState(0);
  const [termId, setTermId] = useState('');
  const [page, setPage] = useState(1);
  const [offerings, setOfferings] = useState([]);
  const [meta, setMeta] = useState(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [listAttempt, setListAttempt] = useState(0);
  const [offeringId, setOfferingId] = useState('');
  const [offering, setOffering] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [notice, setNotice] = useState(''); // REQ-026: success message after a delete

  // Retrieve every stored term and suppress results from obsolete loads.
  useEffect(() => {
    let active = true;
    getTerms().then(
      // Populate the selector only after its entire paginated lookup succeeds.
      (records) => {
        if (active) {
          setTerms(records);
          setTermsLoading(false);
        }
      },
      // Keep lookup failures recoverable without asking for database identifiers.
      (error) => {
        if (active) {
          setTermsError(getErrorMessage(error));
          setTermsLoading(false);
        }
      },
    );
    // Ignore pending results after retry or navigation away.
    return () => {
      active = false;
    };
  }, [termsAttempt]);

  // Read both publication states in the selected term and current result page.
  useEffect(() => {
    if (!termId) return undefined;
    let active = true;
    listOfferings({ term: termId, page, limit: 10 }).then(
      // Replace the page only if its term and pagination context remain current.
      (result) => {
        if (active) {
          setOfferings(result.offerings);
          setMeta(result.meta);
          setListLoading(false);
        }
      },
      // Display a retryable list failure instead of an incorrect empty result.
      (error) => {
        if (active) {
          setListError(getErrorMessage(error));
          setListLoading(false);
        }
      },
    );
    // Prevent a slow former term or page from overwriting the new selection.
    return () => {
      active = false;
    };
  }, [termId, page, listAttempt]);

  // Load a fresh complete record for the selected offering.
  useEffect(() => {
    if (!offeringId) return undefined;
    let active = true;
    getOffering(offeringId).then(
      // Retain only the response for the still-selected record in the selected term.
      (record) => {
        if (!active) return;
        if (record.term?._id !== termId) {
          setDetailError(
            'This offering is no longer in the selected academic term. Refresh the list.',
          );
        } else {
          setOffering(record);
        }
        setDetailLoading(false);
      },
      // Preserve the selection so a failed detail request can be retried.
      (error) => {
        if (active) {
          setDetailError(getErrorMessage(error));
          setDetailLoading(false);
        }
      },
    );
    // Ignore old offering responses after term, page, selection or retry changes.
    return () => {
      active = false;
    };
  }, [offeringId, termId, detailAttempt]);

  // Clear all detail feedback immediately when its list context changes.
  function clearDetail() {
    setNotice('');
    setOfferingId('');
    setOffering(null);
    setDetailError('');
    setDetailLoading(false);
  }

  // Hide obsolete rows and counts while requesting the next list context.
  function clearList(nextTermId) {
    clearDetail();
    setOfferings([]);
    setMeta(null);
    setListError('');
    setListLoading(Boolean(nextTermId));
  }

  // Start every newly selected academic term at its first page.
  function selectTerm(event) {
    clearList(event.target.value);
    setTermId(event.target.value);
    setPage(1);
  }

  // Prevent a previous page's selected offering from remaining visible.
  function changePage(nextPage) {
    clearList(termId);
    setPage(nextPage);
  }

  // Clear the previous offering synchronously before starting another detail request.
  function selectOffering(id) {
    setNotice('');
    setOffering(null);
    setDetailError('');
    setDetailLoading(true);
    setOfferingId(id);
    setDetailAttempt(detailAttempt + 1);
  }

  // Retry the complete stored-term lookup.
  function retryTerms() {
    setTermsError('');
    setTermsLoading(true);
    setTermsAttempt(termsAttempt + 1);
  }

  // Reload the current page and invalidate its prior details.
  function retryList() {
    clearList(termId);
    setListAttempt(listAttempt + 1);
  }

  // Request the selected offering again after a transient failure.
  function retryDetail() {
    selectOffering(offeringId);
  }

  // REQ-026: deletes one slot and shows the updated offering returned by the server.
  async function handleDeleteSlot(slotId) {
    const updated = await deleteSlot(offeringId, slotId);
    setOffering(updated);
    setNotice('The slot was deleted.');
  }

  // REQ-026: deletes the selected offering, then reloads the list without it.
  async function handleDeleteOffering() {
    const { code, name } = offering.course ?? {};
    await deleteOffering(offeringId);
    // If it was the only offering on a later page, that page no longer exists: go back one page.
    if (offerings.length === 1 && page > 1) changePage(page - 1);
    else retryList();
    setNotice(`${code} ${name} was deleted.`);
  }

  // REQ-027: publishes or unpublishes the selected offering, then updates its details and its row in the list.
  async function handleSetPublication(isPublished) {
    const updated = await setPublication(offeringId, isPublished);
    setOffering(updated);
    setOfferings((list) => list.map((item) => (item._id === updated._id ? updated : item)));
    setNotice(
      `${updated.course?.code} ${updated.course?.name} was ${isPublished ? 'published' : 'unpublished'}.`,
    );
  }

  // REQ-025: saves an offering edit (instructors / eligible groups) and shows the updated details.
  async function handleUpdateOffering(changes) {
    const updated = await updateOffering(offeringId, changes);
    setOffering(updated);
    setNotice(`${updated.course?.code} ${updated.course?.name} was updated.`);
  }

  // REQ-025: saves a slot edit and shows the updated offering returned by the server.
  async function handleUpdateSlot(slotId, changes) {
    const updated = await updateSlot(offeringId, slotId, changes);
    setOffering(updated);
    setNotice('The slot was updated.');
  }

  // REQ-025: adds a slot and shows the updated offering returned by the server.
  async function handleAddSlot(slot) {
    const updated = await addSlot(offeringId, slot);
    setOffering(updated);
    setNotice('The slot was added.');
  }

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" component="h1">
          View course offerings
        </Typography>
        <Typography color="text.secondary">
          Choose an academic term to view its published and unpublished offerings.
        </Typography>
      </Box>
      <Paper sx={{ p: { xs: 2, md: 3 } }}>
        <Stack spacing={2}>
          {termsLoading && <Typography role="status">Loading academic terms…</Typography>}
          {termsError && (
            <Alert severity="error" action={<Button onClick={retryTerms}>Retry terms</Button>}>
              {termsError}
            </Alert>
          )}
          <TextField
            select
            fullWidth
            label="Academic term"
            value={termId}
            onChange={selectTerm}
            disabled={termsLoading || Boolean(termsError) || terms.length === 0}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          >
            <option value="">Select an academic term</option>
            {terms.map(
              // Label real stored terms with their academic identity, never a manual ID input.
              (term) => (
                <option key={term._id} value={term._id}>
                  {term.academicYear} — {term.season}
                </option>
              ),
            )}
          </TextField>
          {!termsLoading && !termsError && terms.length === 0 && (
            <Alert severity="info">No academic terms are available.</Alert>
          )}
        </Stack>
      </Paper>
      {notice && (
        <Alert severity="success" onClose={() => setNotice('')}>
          {notice}
        </Alert>
      )}
      {termId && (
        <Box component="section" aria-label="Course offerings" aria-busy={listLoading}>
          <Stack spacing={2}>
            {listLoading && <Typography role="status">Loading course offerings…</Typography>}
            {listError && (
              <Alert severity="error" action={<Button onClick={retryList}>Retry offerings</Button>}>
                {listError}
              </Alert>
            )}
            {!listLoading && !listError && meta && (
              <>
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Typography>
                    {meta.total} offering{meta.total === 1 ? '' : 's'} in this term
                  </Typography>
                  <Button onClick={retryList}>Refresh offerings</Button>
                </Stack>
                {offerings.length === 0 && (
                  <Alert severity="info">No course offerings found in this academic term.</Alert>
                )}
                {offerings.map(
                  // Make every offering selectable without requiring the user to know its ID.
                  (item) => (
                    <Paper key={item._id} sx={{ p: 2 }}>
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={2}
                        justifyContent="space-between"
                        alignItems={{ sm: 'center' }}
                      >
                        <Box>
                          <Typography variant="h6" component="h2">
                            {item.course?.code} — {item.course?.name}
                          </Typography>
                          <Chip
                            size="small"
                            label={item.isPublished ? 'Published' : 'Unpublished'}
                            color={item.isPublished ? 'success' : 'default'}
                          />
                        </Box>
                        <Button
                          variant={offeringId === item._id ? 'contained' : 'outlined'}
                          aria-label={`View details for ${item.course?.code}`}
                          aria-pressed={offeringId === item._id}
                          // Load details for this offering while preserving the current list.
                          onClick={() => selectOffering(item._id)}
                        >
                          View details
                        </Button>
                      </Stack>
                    </Paper>
                  ),
                )}
                {meta.pages > 0 && (
                  <Stack direction="row" spacing={2} alignItems="center" justifyContent="center">
                    <Button
                      disabled={page <= 1}
                      // Move to the preceding result page.
                      onClick={() => changePage(page - 1)}
                    >
                      Previous
                    </Button>
                    <Typography>
                      Page {page} of {meta.pages}
                    </Typography>
                    <Button
                      disabled={page >= meta.pages}
                      // Move to the next result page.
                      onClick={() => changePage(page + 1)}
                    >
                      Next
                    </Button>
                  </Stack>
                )}
              </>
            )}
          </Stack>
        </Box>
      )}
      {detailLoading && <Typography role="status">Loading offering details…</Typography>}
      {detailError && (
        <Alert severity="error" action={<Button onClick={retryDetail}>Retry details</Button>}>
          {detailError}
        </Alert>
      )}
      {offering && (
        <OfferingDetails
          offering={offering}
          onDeleteOffering={handleDeleteOffering}
          onDeleteSlot={handleDeleteSlot}
          onSetPublication={handleSetPublication}
          onUpdateOffering={handleUpdateOffering}
          onUpdateSlot={handleUpdateSlot}
          onAddSlot={handleAddSlot}
        />
      )}
    </Stack>
  );
}
