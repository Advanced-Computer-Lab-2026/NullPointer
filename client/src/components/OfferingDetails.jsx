import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { getErrorMessage } from '../api/http';
import { MAJORS, SLOT_DAYS, SLOT_TYPES } from '../utils/constants';

// Show a term instant with its timezone, without treating it as a timetable time.
function formatDate(value) {
  return value
    ? new Date(value).toLocaleString(undefined, { timeZoneName: 'short' })
    : 'Not available';
}

// Present a label and its persisted value consistently across offering metadata.
function Detail({ label, children }) {
  return (
    <Box>
      <Typography component="dt" fontWeight={600}>
        {label}
      </Typography>
      <Typography component="dd" sx={{ m: 0 }}>
        {children ?? 'Not available'}
      </Typography>
    </Box>
  );
}

// REQ-025: the edit dialogs take their choices from utils/constants.js (MAJORS, SLOT_TYPES, SLOT_DAYS), the
// client mirror of the server's constants; the server still validates every value.
const SLOT_FIELDS = ['type', 'groupNumber', 'day', 'startTime', 'endTime', 'room', 'maxCapacity'];
const nativeSelect = { select: { native: true }, inputLabel: { shrink: true } };

// REQ-025: dialog to change an offering's instructors and eligible groups. It is only mounted while open,
// so its fields always start from the offering's current values.
function EditOfferingDialog({ offering, onSave, onClose }) {
  const [instructors, setInstructors] = useState((offering.instructors ?? []).join(', '));
  const [groups, setGroups] = useState(
    (offering.eligibleGroups ?? []).map((group) => ({
      major: group.major,
      semester: String(group.semester),
    })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Changes one field of one eligible group row.
  function changeGroup(index, field, value) {
    setGroups((list) =>
      list.map((group, i) => (i === index ? { ...group, [field]: value } : group)),
    );
  }

  // Sends both lists; on failure keeps the dialog open with the server's reason.
  async function save() {
    const names = instructors
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
    if (names.length === 0) return setError('Enter at least one instructor.');
    if (groups.length === 0) return setError('Add at least one eligible group.');
    setSaving(true);
    setError('');
    try {
      await onSave({
        instructors: names,
        eligibleGroups: groups.map((group) => ({
          major: group.major,
          semester: Number(group.semester),
        })),
      });
      onClose();
    } catch (saveError) {
      setError(getErrorMessage(saveError));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={saving ? undefined : onClose}
      aria-labelledby="edit-offering-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="edit-offering-title">Edit offering</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="Instructors"
            value={instructors}
            onChange={(event) => setInstructors(event.target.value)}
            helperText="Separate names with commas."
            fullWidth
          />
          <Typography fontWeight={600}>Eligible major / semester groups</Typography>
          {groups.map((group, index) => (
            // Rows have no id of their own, so their position is their key.
            <Stack key={index} direction="row" spacing={1} alignItems="center">
              <TextField
                select
                label="Major"
                value={group.major}
                slotProps={nativeSelect}
                onChange={(event) => changeGroup(index, 'major', event.target.value)}
                sx={{ minWidth: 120 }}
              >
                {MAJORS.map((major) => (
                  <option key={major} value={major}>
                    {major}
                  </option>
                ))}
              </TextField>
              <TextField
                type="number"
                label="Semester"
                value={group.semester}
                slotProps={{ htmlInput: { min: 1, max: 12 } }}
                onChange={(event) => changeGroup(index, 'semester', event.target.value)}
                sx={{ width: 120 }}
              />
              <Button
                color="error"
                aria-label={`Remove group ${index + 1}`}
                onClick={() => setGroups((list) => list.filter((_, i) => i !== index))}
              >
                Remove
              </Button>
            </Stack>
          ))}
          <Box>
            <Button
              onClick={() => setGroups((list) => [...list, { major: MAJORS[0], semester: '1' }])}
            >
              Add group
            </Button>
          </Box>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button variant="contained" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// A blank slot for the Add slot dialog.
const NEW_SLOT = {
  type: SLOT_TYPES[0],
  groupNumber: '',
  day: SLOT_DAYS[0],
  startTime: '',
  endTime: '',
  room: '',
  maxCapacity: '',
  assignedCount: 0,
};

// REQ-025: dialog to change one slot, or to add a new one when `slot` is not given. When editing, only the
// fields that actually changed are sent, matching the partial update on the server; when adding, all are sent.
function EditSlotDialog({ slot, onSave, onClose }) {
  const adding = !slot;
  const saved = slot ?? NEW_SLOT;
  const [values, setValues] = useState(() =>
    Object.fromEntries(SLOT_FIELDS.map((field) => [field, String(saved[field] ?? '')])),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Returns an onChange handler that updates one field.
  const update = (field) => (event) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));

  async function save() {
    const typed = {
      ...values,
      groupNumber: Number(values.groupNumber),
      maxCapacity: Number(values.maxCapacity),
      room: values.room.trim(),
    };
    const changes = Object.fromEntries(
      SLOT_FIELDS.filter((field) => adding || typed[field] !== saved[field]).map((field) => [
        field,
        typed[field],
      ]),
    );
    if (Object.keys(changes).length === 0) return onClose();
    setSaving(true);
    setError('');
    try {
      await onSave(changes);
      onClose();
    } catch (saveError) {
      setError(getErrorMessage(saveError));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={saving ? undefined : onClose}
      aria-labelledby="edit-slot-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="edit-slot-title">{adding ? 'Add slot' : 'Edit slot'}</DialogTitle>
      <DialogContent>
        <Box
          sx={{ mt: 1, display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}
        >
          <TextField
            select
            label="Type"
            value={values.type}
            onChange={update('type')}
            slotProps={nativeSelect}
          >
            {SLOT_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </TextField>
          <TextField
            type="number"
            label="Group number"
            value={values.groupNumber}
            onChange={update('groupNumber')}
            slotProps={{ htmlInput: { min: 1 } }}
          />
          <TextField
            select
            label="Day"
            value={values.day}
            onChange={update('day')}
            slotProps={nativeSelect}
          >
            {SLOT_DAYS.map((day) => (
              <option key={day} value={day}>
                {day}
              </option>
            ))}
          </TextField>
          <TextField label="Room" value={values.room} onChange={update('room')} />
          <TextField
            type="time"
            label="Start"
            value={values.startTime}
            onChange={update('startTime')}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            type="time"
            label="End"
            value={values.endTime}
            onChange={update('endTime')}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            type="number"
            label="Maximum capacity"
            value={values.maxCapacity}
            onChange={update('maxCapacity')}
            slotProps={{ htmlInput: { min: 1 } }}
            helperText={
              adding ? undefined : `At least ${saved.assignedCount} (students already assigned).`
            }
          />
        </Box>
        <Typography color="text.secondary" variant="body2" sx={{ mt: 2 }}>
          {adding
            ? 'The new slot starts with no assigned students. It must not be an exact copy of another slot of this offering.'
            : "If a schedule template uses this slot, its type and group number can't change, and a new day, time or " +
              "room must not clash with the template's other sessions or with a room another template uses."}
        </Typography>
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button variant="contained" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : adding ? 'Add' : 'Save'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// Render the server's complete offering metadata and every teaching group's capacity.
// REQ-026: when onDeleteOffering / onDeleteSlot are given, shows delete buttons with a confirmation dialog.
// REQ-027: when onSetPublication is given, shows a Publish / Unpublish button.
// REQ-025: when onUpdateOffering / onUpdateSlot are given, shows Edit buttons that open edit dialogs.
export default function OfferingDetails({
  offering,
  onDeleteOffering,
  onDeleteSlot,
  onSetPublication,
  onUpdateOffering,
  onUpdateSlot,
  onAddSlot,
}) {
  const { course, term, instructors = [], eligibleGroups = [], slots = [] } = offering;

  // REQ-026: what the admin is about to delete: null, { kind: 'offering' } or { kind: 'slot', slot }.
  const [pending, setPending] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [publishing, setPublishing] = useState(false); // REQ-027: true while the request runs
  const [publicationError, setPublicationError] = useState(''); // REQ-027: the server's refusal
  const [editing, setEditing] = useState(null); // REQ-025: null, { kind: 'offering' }, { kind: 'slot', slot } or { kind: 'new-slot' }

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

  const describeSlot = (slot) =>
    `${slot.type} group ${slot.groupNumber}, ${slot.day} ${slot.startTime}–${slot.endTime}, room ${slot.room}`;

  return (
    <Paper
      component="section"
      aria-labelledby="offering-details-heading"
      sx={{ p: { xs: 2, md: 3 } }}
    >
      <Stack spacing={3}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          justifyContent="space-between"
          alignItems={{ sm: 'flex-start' }}
        >
          <Box>
            <Typography id="offering-details-heading" variant="h5" component="h2">
              Offering details: {course?.code} {course?.name}
            </Typography>
            <Chip
              label={offering.isPublished ? 'Published' : 'Unpublished'}
              color={offering.isPublished ? 'success' : 'default'}
              sx={{ mt: 1 }}
            />
          </Box>
          <Stack direction="row" spacing={1}>
            {onUpdateOffering && (
              <Button variant="outlined" onClick={() => setEditing({ kind: 'offering' })}>
                Edit offering
              </Button>
            )}
            {onSetPublication && (
              <Button variant="outlined" onClick={togglePublication} disabled={publishing}>
                {publishing ? 'Saving…' : offering.isPublished ? 'Unpublish' : 'Publish'}
              </Button>
            )}
            {onDeleteOffering && (
              <Button
                color="error"
                variant="outlined"
                onClick={() => askToDelete({ kind: 'offering' })}
              >
                Delete offering
              </Button>
            )}
          </Stack>
        </Stack>
        {!offering.isPublished && (
          <Alert severity="info">
            This offering is unpublished and cannot be scheduled in this term.
          </Alert>
        )}
        {publicationError && (
          <Alert severity="error" onClose={() => setPublicationError('')}>
            {publicationError}
          </Alert>
        )}
        <Box
          component="dl"
          sx={{ m: 0, display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}
        >
          <Detail label="Academic year and term">
            {term ? `${term.academicYear} — ${term.season}` : 'Not available'}
          </Detail>
          <Detail label="Assigned instructors">{instructors.join(', ') || 'None assigned'}</Detail>
          <Detail label="Eligible major / semester groups">
            {eligibleGroups
              .map(
                // Keep eligibility separate from catalogue recommendations.
                (group) => `${group.major} / semester ${group.semester}`,
              )
              .join(', ') || 'None'}
          </Detail>
          <Detail label="Course type">{course?.type}</Detail>
          <Detail label="Credit hours">{course?.creditHours}</Detail>
          <Detail label="Lecture / tutorial / lab hours">
            {course
              ? `${course.lectureHours} / ${course.tutorialHours} / ${course.labHours}`
              : 'Not available'}
          </Detail>
          <Detail label="Catalogue majors">{course?.majors?.join(', ')}</Detail>
          <Detail label="Recommended semesters">
            {course?.recommendedSemesters
              ?.map(
                // Preserve the catalogue's own major and semester values.
                (group) => `${group.major} / semester ${group.semester}`,
              )
              .join(', ')}
          </Detail>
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
          <Typography variant="h6" component="h3">
            Lecture, tutorial and lab groups
          </Typography>
          <Typography color="text.secondary">
            Remaining capacity is calculated by the system.
          </Typography>
          {onAddSlot && (
            <Button
              variant="outlined"
              sx={{ my: 1 }}
              onClick={() => setEditing({ kind: 'new-slot' })}
            >
              Add slot
            </Button>
          )}
          {slots.length === 0 ? (
            <Alert severity="info">No teaching groups recorded.</Alert>
          ) : (
            <TableContainer tabIndex={0} role="region" aria-label="Teaching groups and capacities">
              <Table size="small" aria-label="Offering teaching slots">
                <TableHead>
                  <TableRow>
                    {[
                      'Type',
                      'Group number',
                      'Day',
                      'Start',
                      'End',
                      'Room',
                      'Maximum capacity',
                      'Assigned students',
                      'Remaining capacity',
                    ].map(
                      // Label each slot field for table navigation.
                      (label) => (
                        <TableCell key={label}>{label}</TableCell>
                      ),
                    )}
                    {(onUpdateSlot || onDeleteSlot) && <TableCell>Actions</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {slots.map(
                    // Show server-supplied remaining capacity without a client-side replacement.
                    (slot) => (
                      <TableRow key={slot._id}>
                        <TableCell>{slot.type}</TableCell>
                        <TableCell>{slot.groupNumber}</TableCell>
                        <TableCell>{slot.day}</TableCell>
                        <TableCell>{slot.startTime}</TableCell>
                        <TableCell>{slot.endTime}</TableCell>
                        <TableCell>{slot.room}</TableCell>
                        <TableCell>{slot.maxCapacity}</TableCell>
                        <TableCell>{slot.assignedCount}</TableCell>
                        <TableCell>{slot.remainingCapacity ?? 'Not available'}</TableCell>
                        {(onUpdateSlot || onDeleteSlot) && (
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            {onUpdateSlot && (
                              <Button
                                size="small"
                                aria-label={`Edit ${describeSlot(slot)}`}
                                onClick={() => setEditing({ kind: 'slot', slot })}
                              >
                                Edit
                              </Button>
                            )}
                            {onDeleteSlot && (
                              <Button
                                size="small"
                                color="error"
                                aria-label={`Delete ${describeSlot(slot)}`}
                                onClick={() => askToDelete({ kind: 'slot', slot })}
                              >
                                Delete
                              </Button>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    ),
                  )}
                </TableBody>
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
          {deleteError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {deleteError}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDialog} disabled={deleting}>
            Cancel
          </Button>
          <Button color="error" variant="contained" onClick={confirmDelete} disabled={deleting}>
            {deleting ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* REQ-025: the edit dialogs, mounted only while open. */}
      {editing?.kind === 'offering' && (
        <EditOfferingDialog
          offering={offering}
          onSave={onUpdateOffering}
          onClose={() => setEditing(null)}
        />
      )}
      {editing?.kind === 'slot' && (
        <EditSlotDialog
          slot={editing.slot}
          onSave={(changes) => onUpdateSlot(editing.slot._id, changes)}
          onClose={() => setEditing(null)}
        />
      )}
      {editing?.kind === 'new-slot' && (
        <EditSlotDialog onSave={onAddSlot} onClose={() => setEditing(null)} />
      )}
    </Paper>
  );
}
