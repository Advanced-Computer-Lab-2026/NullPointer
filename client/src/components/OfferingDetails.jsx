import { useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogContentText,
  DialogTitle, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import { getErrorMessage } from '../api/http';

// Show a term instant with its timezone, without treating it as a timetable time.
function formatDate(value) {
  return value ? new Date(value).toLocaleString(undefined, { timeZoneName: 'short' }) : 'Not available';
}

// Present a label and its persisted value consistently across offering metadata.
function Detail({ label, children }) {
  return <Box><Typography component="dt" fontWeight={600}>{label}</Typography>
    <Typography component="dd" sx={{ m: 0 }}>{children ?? 'Not available'}</Typography></Box>;
}

// Render the server's complete offering metadata and every teaching group's capacity.
// REQ-026: when onDeleteOffering / onDeleteSlot are given, shows delete buttons with a confirmation dialog.
// REQ-027: when onSetPublication is given, shows a Publish / Unpublish button.
export default function OfferingDetails({ offering, onDeleteOffering, onDeleteSlot, onSetPublication }) {
  const { course, term, instructors = [], eligibleGroups = [], slots = [] } = offering;

  // REQ-026: what the admin is about to delete: null, { kind: 'offering' } or { kind: 'slot', slot }.
  const [pending, setPending] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [publishing, setPublishing] = useState(false); // REQ-027: true while the request runs
  const [publicationError, setPublicationError] = useState(''); // REQ-027: the server's refusal

  // REQ-026: opens the confirmation dialog for the offering or one slot.
  function askToDelete(target) {
    setDeleteError('');
    setPending(target);
  }

  // REQ-026: closes the dialog, unless a delete is still running.
  function closeDialog() {
    if (!deleting) setPending(null);
  }

  // REQ-026: runs the delete through the page; on failure keeps the dialog open with the server's reason.
  async function confirmDelete() {
    setDeleting(true);
    setDeleteError('');
    try {
      if (pending.kind === 'offering') await onDeleteOffering();
      else await onDeleteSlot(pending.slot._id);
      setPending(null);
    } catch (error) {
      setDeleteError(getErrorMessage(error));
    } finally {
      setDeleting(false);
    }
  }

  // REQ-027: publishes or unpublishes through the page; on failure shows the server's reason.
  async function togglePublication() {
    setPublishing(true);
    setPublicationError('');
    try {
      await onSetPublication(!offering.isPublished);
    } catch (error) {
      setPublicationError(getErrorMessage(error));
    } finally {
      setPublishing(false);
    }
  }

  const describeSlot = (slot) => `${slot.type} group ${slot.groupNumber}, ${slot.day} ${slot.startTime}–${slot.endTime}, room ${slot.room}`;

  return (
    <Paper component="section" aria-labelledby="offering-details-heading" sx={{ p: { xs: 2, md: 3 } }}>
      <Stack spacing={3}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} justifyContent="space-between" alignItems={{ sm: 'flex-start' }}>
          <Box>
            <Typography id="offering-details-heading" variant="h5" component="h2">
              Offering details: {course?.code} {course?.name}
            </Typography>
            <Chip label={offering.isPublished ? 'Published' : 'Unpublished'}
              color={offering.isPublished ? 'success' : 'default'} sx={{ mt: 1 }} />
          </Box>
          <Stack direction="row" spacing={1}>
            {onSetPublication && <Button variant="outlined" onClick={togglePublication} disabled={publishing}>
              {publishing ? 'Saving…' : offering.isPublished ? 'Unpublish' : 'Publish'}
            </Button>}
            {onDeleteOffering && <Button color="error" variant="outlined"
              onClick={() => askToDelete({ kind: 'offering' })}>Delete offering</Button>}
          </Stack>
        </Stack>
        {!offering.isPublished && <Alert severity="info">
          This offering is unpublished and cannot be scheduled in this term.
        </Alert>}
        {publicationError && <Alert severity="error" onClose={() => setPublicationError('')}>
          {publicationError}
        </Alert>}
        <Box component="dl" sx={{ m: 0, display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
          <Detail label="Academic year and term">{term ? `${term.academicYear} — ${term.season}` : 'Not available'}</Detail>
          <Detail label="Assigned instructors">{instructors.join(', ') || 'None assigned'}</Detail>
          <Detail label="Eligible major / semester groups">{eligibleGroups.map(
            // Keep eligibility separate from catalogue recommendations.
            (group) => `${group.major} / semester ${group.semester}`,
          ).join(', ') || 'None'}</Detail>
          <Detail label="Course type">{course?.type}</Detail>
          <Detail label="Credit hours">{course?.creditHours}</Detail>
          <Detail label="Lecture / tutorial / lab hours">{course ? `${course.lectureHours} / ${course.tutorialHours} / ${course.labHours}` : 'Not available'}</Detail>
          <Detail label="Catalogue majors">{course?.majors?.join(', ')}</Detail>
          <Detail label="Recommended semesters">{course?.recommendedSemesters?.map(
            // Preserve the catalogue's own major and semester values.
            (group) => `${group.major} / semester ${group.semester}`,
          ).join(', ')}</Detail>
          <Detail label="Offering seasons">{course?.offeringSeasons?.join(', ')}</Detail>
          <Detail label="Prerequisites">{course?.prerequisites?.join(', ') || 'None'}</Detail>
          <Detail label="Term start">{formatDate(term?.termStart)}</Detail>
          <Detail label="Term end">{formatDate(term?.termEnd)}</Detail>
          <Detail label="Teaching start">{formatDate(term?.teachingStart)}</Detail>
          <Detail label="Teaching end">{formatDate(term?.teachingEnd)}</Detail>
          <Detail label="Advising deadline">{formatDate(term?.advisingDeadline)}</Detail>
          <Detail label="Swap deadline">{formatDate(term?.swapDeadline)}</Detail>
        </Box>
        <Box>
          <Typography variant="h6" component="h3">Lecture, tutorial and lab groups</Typography>
          <Typography color="text.secondary">Remaining capacity is calculated by the system.</Typography>
          {slots.length === 0 ? <Alert severity="info">No teaching groups recorded.</Alert> : (
            <TableContainer tabIndex={0} role="region" aria-label="Teaching groups and capacities">
              <Table size="small" aria-label="Offering teaching slots">
                <TableHead><TableRow>
                  {['Type', 'Group number', 'Day', 'Start', 'End', 'Room', 'Maximum capacity', 'Assigned students', 'Remaining capacity'].map(
                    // Label each slot field for table navigation.
                    (label) => <TableCell key={label}>{label}</TableCell>,
                  )}
                  {onDeleteSlot && <TableCell>Actions</TableCell>}
                </TableRow></TableHead>
                <TableBody>{slots.map(
                  // Show server-supplied remaining capacity without a client-side replacement.
                  (slot) => <TableRow key={slot._id}>
                    <TableCell>{slot.type}</TableCell><TableCell>{slot.groupNumber}</TableCell>
                    <TableCell>{slot.day}</TableCell><TableCell>{slot.startTime}</TableCell>
                    <TableCell>{slot.endTime}</TableCell><TableCell>{slot.room}</TableCell>
                    <TableCell>{slot.maxCapacity}</TableCell><TableCell>{slot.assignedCount}</TableCell>
                    <TableCell>{slot.remainingCapacity ?? 'Not available'}</TableCell>
                    {onDeleteSlot && <TableCell>
                      <Button size="small" color="error" aria-label={`Delete ${describeSlot(slot)}`}
                        onClick={() => askToDelete({ kind: 'slot', slot })}>Delete</Button>
                    </TableCell>}
                  </TableRow>,
                )}</TableBody>
              </Table>
            </TableContainer>
          )}
        </Box>
      </Stack>

      {/* REQ-026: one confirmation dialog for both kinds of delete. */}
      <Dialog open={Boolean(pending)} onClose={closeDialog} aria-labelledby="delete-dialog-title">
        <DialogTitle id="delete-dialog-title">
          {pending?.kind === 'offering' ? 'Delete this offering?' : 'Delete this slot?'}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {pending?.kind === 'offering'
              ? `${course?.code} ${course?.name} and all its slots will be permanently deleted from this term.`
              : pending && `The ${describeSlot(pending.slot)} will be permanently deleted.`}
          </DialogContentText>
          {deleteError && <Alert severity="error" sx={{ mt: 2 }}>{deleteError}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDialog} disabled={deleting}>Cancel</Button>
          <Button color="error" variant="contained" onClick={confirmDelete} disabled={deleting}>
            {deleting ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
