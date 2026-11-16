import { useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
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
import { ConfirmDialog, InlineAlert, StatusChip } from '../ui';

const formatDate = (value) => {
  if (!value || Number.isNaN(new Date(value).getTime())) return 'Not available';
  return new Date(value).toLocaleString(undefined, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};
const describeSlot = (slot) => `${slot.type} group ${slot.groupNumber}`;
const SLOT_FIELDS = ['type', 'groupNumber', 'day', 'startTime', 'endTime', 'room', 'maxCapacity'];

function Detail({ label, value }) {
  return (
    <Box sx={{ borderLeft: 2, borderColor: 'divider', pl: 1.5, py: 0.25, minWidth: 0 }}>
      <Typography
        component="dt"
        variant="caption"
        color="text.secondary"
        sx={{ fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}
      >
        {label}
      </Typography>
      <Typography component="dd" sx={{ m: 0, mt: 0.5, fontWeight: 600, overflowWrap: 'anywhere' }}>
        {value || 'Not available'}
      </Typography>
    </Box>
  );
}

function OfferingEditDialog({ offering, onSave, onClose }) {
  const [instructors, setInstructors] = useState(offering.instructors?.join(', ') ?? '');
  const [groups, setGroups] = useState(offering.eligibleGroups ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    const names = instructors
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
    if (!names.length) return setError('Enter at least one instructor.');
    if (!groups.length) return setError('Add at least one eligible group.');
    setSaving(true);
    setError('');
    try {
      await onSave({ instructors: names, eligibleGroups: groups });
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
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
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField
            label="Instructors"
            value={instructors}
            onChange={(event) => setInstructors(event.target.value)}
            helperText="Separate names with commas."
            fullWidth
          />
          {groups.map((group, index) => (
            <Stack key={index} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <TextField
                select
                label="Major"
                value={group.major}
                onChange={(event) =>
                  setGroups((list) =>
                    list.map((item, i) =>
                      i === index ? { ...item, major: event.target.value } : item,
                    ),
                  )
                }
                fullWidth
              >
                {MAJORS.map((major) => (
                  <MenuItem key={major} value={major}>
                    {major}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                type="number"
                label="Semester"
                value={group.semester}
                onChange={(event) =>
                  setGroups((list) =>
                    list.map((item, i) =>
                      i === index ? { ...item, semester: Number(event.target.value) } : item,
                    ),
                  )
                }
                slotProps={{ htmlInput: { min: 1, max: 12 } }}
                fullWidth
              />
              <Button
                type="button"
                color="error"
                aria-label={`Remove group ${index + 1}`}
                onClick={() => setGroups((list) => list.filter((_, i) => i !== index))}
                disabled={groups.length === 1}
              >
                Remove
              </Button>
            </Stack>
          ))}
          <Button
            type="button"
            onClick={() => setGroups((list) => [...list, { major: MAJORS[0], semester: 1 }])}
            sx={{ alignSelf: 'flex-start' }}
          >
            Add eligible group
          </Button>
          {error && <InlineAlert severity="error">{error}</InlineAlert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button variant="contained" loading={saving} onClick={save}>
          Save changes
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function SlotEditDialog({ slot, onSave, onClose }) {
  const adding = !slot;
  const saved = slot ?? {
    type: SLOT_TYPES[0],
    groupNumber: '',
    day: '',
    startTime: '',
    endTime: '',
    room: '',
    maxCapacity: '',
  };
  const [values, setValues] = useState(() =>
    Object.fromEntries(SLOT_FIELDS.map((field) => [field, String(saved[field] ?? '')])),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (field) => (event) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));
  async function save() {
    const typed = {
      ...values,
      groupNumber: Number(values.groupNumber),
      maxCapacity: Number(values.maxCapacity),
      room: values.room.trim(),
    };
    // Adding sends every field; editing sends only what changed (the server forbids seat counts).
    const changes = Object.fromEntries(
      SLOT_FIELDS.filter((field) => adding || typed[field] !== saved[field]).map((field) => [
        field,
        typed[field],
      ]),
    );
    if (!Object.keys(changes).length) return onClose();
    setSaving(true);
    setError('');
    try {
      await onSave(changes);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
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
      <DialogTitle id="edit-slot-title">{adding ? 'Add teaching group' : `Edit ${describeSlot(slot)}`}</DialogTitle>
      <DialogContent>
        <Box
          sx={{ pt: 1, display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}
        >
          <TextField select label="Type" value={values.type} onChange={set('type')}>
            {SLOT_TYPES.map((type) => (
              <MenuItem key={type} value={type}>
                {type}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            type="number"
            label="Group number"
            value={values.groupNumber}
            onChange={set('groupNumber')}
            slotProps={{ htmlInput: { min: 1 } }}
          />
          <TextField select label="Day" value={values.day} onChange={set('day')}>
            {SLOT_DAYS.map((day) => (
              <MenuItem key={day} value={day}>
                {day}
              </MenuItem>
            ))}
          </TextField>
          <TextField label="Room" value={values.room} onChange={set('room')} />
          <TextField
            type="time"
            label="Start time"
            value={values.startTime}
            onChange={set('startTime')}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            type="time"
            label="End time"
            value={values.endTime}
            onChange={set('endTime')}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            type="number"
            label="Maximum capacity"
            value={values.maxCapacity}
            onChange={set('maxCapacity')}
            helperText={
              slot?.assignedCount ? `At least ${slot.assignedCount} (students already assigned).` : ''
            }
            slotProps={{ htmlInput: { min: Math.max(1, slot?.assignedCount ?? 0) } }}
          />
          {error && <InlineAlert severity="error">{error}</InlineAlert>}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button variant="contained" loading={saving} onClick={save}>
          {adding ? 'Add group' : 'Save changes'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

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
  const [editing, setEditing] = useState(null);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  async function confirmDelete() {
    setBusy(true);
    setActionError('');
    try {
      if (pending.kind === 'offering') await onDeleteOffering();
      else await onDeleteSlot(pending.slot._id);
      setPending(null);
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function togglePublication() {
    setBusy(true);
    setActionError('');
    try {
      await onSetPublication(!offering.isPublished);
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack spacing={4}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        justifyContent="space-between"
        alignItems={{ sm: 'center' }}
        sx={{ pb: 2, borderBottom: 1, borderColor: 'divider' }}
      >
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Typography variant="h5">{course?.code}</Typography>
          <StatusChip
            status={offering.isPublished ? 'published' : 'draft'}
            label={offering.isPublished ? 'Published' : 'Unpublished'}
          />
        </Stack>
        <Stack direction="row" spacing={1} flexWrap="wrap" rowGap={1}>
          {onUpdateOffering && (
            <Button
              size="small"
              variant="outlined"
              onClick={() => setEditing({ kind: 'offering' })}
            >
              Edit offering
            </Button>
          )}
          {onSetPublication && (
            <Button size="small" variant="outlined" onClick={togglePublication} disabled={busy}>
              {offering.isPublished ? 'Unpublish' : 'Publish'}
            </Button>
          )}
          {onDeleteOffering && (
            <Button
              size="small"
              color="error"
              variant="outlined"
              onClick={() => {
                setActionError('');
                setPending({ kind: 'offering' });
              }}
            >
              Delete
            </Button>
          )}
        </Stack>
      </Stack>
      {actionError && (
        <InlineAlert severity="error" title="Could not complete action">
          {actionError}
        </InlineAlert>
      )}
      {!offering.isPublished && (
        <InlineAlert severity="info" title="Unpublished offering">
          This offering cannot be scheduled in this term.
        </InlineAlert>
      )}
      <Box
        component="dl"
        sx={{
          m: 0,
          display: 'grid',
          gap: 2.5,
          gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(3, 1fr)' },
        }}
      >
        <Detail
          label="Academic year and term"
          value={term && `${term.academicYear} — ${term.season}`}
        />
        <Detail label="Assigned instructors" value={instructors.join(', ')} />
        <Detail
          label="Eligible groups"
          value={eligibleGroups
            .map((group) => `${group.major} / semester ${group.semester}`)
            .join(', ')}
        />
        <Detail label="Course type" value={course?.type} />
        <Detail label="Credit hours" value={course?.creditHours} />
        <Detail
          label="Lecture / tutorial / lab hours"
          value={course && `${course.lectureHours} / ${course.tutorialHours} / ${course.labHours}`}
        />
        <Detail label="Term start" value={formatDate(term?.termStart)} />
        <Detail label="Term end" value={formatDate(term?.termEnd)} />
        <Detail
          label="Teaching period"
          value={term && `${formatDate(term.teachingStart)} — ${formatDate(term.teachingEnd)}`}
        />
        <Detail label="Advising deadline" value={formatDate(term?.advisingDeadline)} />
        <Detail label="Swap deadline" value={formatDate(term?.swapDeadline)} />
      </Box>
      <Box sx={{ pt: 3, borderTop: 1, borderColor: 'divider' }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ sm: 'center' }}
          spacing={1}
        >
          <Box>
            <Typography variant="h6">Teaching groups</Typography>
            <Typography variant="body2" color="text.secondary">
              Capacity is calculated by the system.
            </Typography>
          </Box>
          {onAddSlot && (
            <Button
              size="small"
              variant="outlined"
              onClick={() => setEditing({ kind: 'new-slot' })}
            >
              Add group
            </Button>
          )}
        </Stack>
        <TableContainer
          sx={{ mt: 2 }}
          tabIndex={0}
          role="region"
          aria-label="Teaching groups and capacities"
        >
          <Table size="small" aria-label="Offering teaching groups">
            <TableHead>
              <TableRow>
                {[
                  'Type',
                  'Group',
                  'Day',
                  'Time',
                  'Room',
                  'Capacity',
                  'Assigned',
                  'Remaining',
                  'Actions',
                ].map((heading) => (
                  <TableCell key={heading}>{heading}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {slots.map((slot) => (
                <TableRow key={slot._id}>
                  <TableCell>{slot.type}</TableCell>
                  <TableCell>{slot.groupNumber}</TableCell>
                  <TableCell>{slot.day}</TableCell>
                  <TableCell>
                    {slot.startTime}–{slot.endTime}
                  </TableCell>
                  <TableCell>{slot.room}</TableCell>
                  <TableCell>{slot.maxCapacity}</TableCell>
                  <TableCell>{slot.assignedCount}</TableCell>
                  <TableCell>{slot.remainingCapacity}</TableCell>
                  <TableCell>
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
                        onClick={() => {
                          setActionError('');
                          setPending({ kind: 'slot', slot });
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>
      <ConfirmDialog
        open={Boolean(pending)}
        title={
          pending?.kind === 'offering' ? 'Delete this offering?' : 'Delete this teaching group?'
        }
        description={
          pending?.kind === 'offering'
            ? 'The offering and all its teaching groups will be permanently removed.'
            : 'This teaching group will be permanently removed.'
        }
        confirmLabel="Delete"
        tone="error"
        loading={busy}
        onClose={() => !busy && setPending(null)}
        onConfirm={confirmDelete}
      />
      {editing?.kind === 'offering' && (
        <OfferingEditDialog
          offering={offering}
          onSave={onUpdateOffering}
          onClose={() => setEditing(null)}
        />
      )}
      {editing?.kind === 'slot' && (
        <SlotEditDialog
          slot={editing.slot}
          onSave={(changes) => onUpdateSlot(editing.slot._id, changes)}
          onClose={() => setEditing(null)}
        />
      )}
      {editing?.kind === 'new-slot' && (
        <SlotEditDialog onSave={onAddSlot} onClose={() => setEditing(null)} />
      )}
    </Stack>
  );
}
