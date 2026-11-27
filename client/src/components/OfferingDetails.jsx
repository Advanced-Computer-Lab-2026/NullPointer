import { useState } from 'react';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import { getErrorMessage } from '../api/http';
import {
  ConfirmDialog,
  DataTable,
  DetailsList,
  FormDialog,
  InlineAlert,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../ui';
import { MAJORS, SLOT_DAYS, SLOT_TYPES } from '../utils/constants';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';

// Show a term instant with its timezone, without treating it as a timetable time.
function formatDate(value) {
  return value
    ? new Date(value).toLocaleString(undefined, { timeZoneName: 'short' })
    : 'Not available';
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
    <FormDialog
      open
      title="Edit offering"
      submitLabel="Save"
      loading={saving}
      error={error}
      onClose={onClose}
      onSubmit={save}
    >
      <TextField
        label="Instructors"
        value={instructors}
        onChange={(event) => setInstructors(event.target.value)}
        helperText="Separate names with commas."
        fullWidth
      />
      <Typography variant="subtitle2">Eligible major / semester groups</Typography>
      {groups.map((group, index) => (
        // Rows have no id of their own, so their position is their key.
        <Stack key={index} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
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
          startIcon={<AddOutlinedIcon />}
          onClick={() => setGroups((list) => [...list, { major: MAJORS[0], semester: '1' }])}
        >
          Add group
        </Button>
      </Box>
    </FormDialog>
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
    <FormDialog
      open
      title={adding ? 'Add slot' : 'Edit slot'}
      submitLabel={adding ? 'Add' : 'Save'}
      loading={saving}
      error={error}
      onClose={onClose}
      onSubmit={save}
    >
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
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
          slotProps={{ htmlInput: { min: Math.max(1, saved.assignedCount ?? 0) } }}
          helperText={
            adding ? undefined : `At least ${saved.assignedCount} (students already assigned).`
          }
        />
      </Box>
      <Typography color="text.secondary" variant="body2">
        {adding
          ? 'The new slot starts with no assigned students. It must not be an exact copy of another slot of this offering.'
          : "If a schedule template uses this slot, its type and group number can't change, and a new day, time or " +
            "room must not clash with the template's other sessions or with a room another template uses."}
      </Typography>
    </FormDialog>
  );
}

const describeSlot = (slot) =>
  `${slot.type} group ${slot.groupNumber}, ${slot.day} ${slot.startTime}–${slot.endTime}, room ${slot.room}`;

const groupsText = (groups) =>
  (groups ?? []).map((group) => `${group.major} / semester ${group.semester}`).join(', ');

// The body of the offering details page (recipe 4.2, details): the page header (course, status chip and actions), then
// the offering, its term dates and every teaching group's capacity, in titled sections.
// REQ-026: when onDeleteOffering / onDeleteSlot are given, shows delete buttons with a confirmation dialog.
// REQ-027: when onSetPublication is given, shows Publish / Unpublish (unpublishing is confirmed first).
// REQ-025: when onUpdateOffering / onUpdateSlot / onAddSlot are given, shows Edit and Add slot buttons.
// The page shows the success message; this component shows failures (in the dialog, or as an error message).
export default function OfferingDetails({
  offering,
  onDeleteOffering,
  onDeleteSlot,
  onSetPublication,
  onUpdateOffering,
  onUpdateSlot,
  onAddSlot,
}) {
  const notify = useNotify();
  const { course, term, instructors = [], eligibleGroups = [], slots = [] } = offering;
  const title = `${course?.code ?? ''} ${course?.name ?? ''}`.trim();

  // REQ-026: what the admin is about to delete: null, { kind: 'offering' } or { kind: 'slot', slot }.
  const [pending, setPending] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [publishing, setPublishing] = useState(false); // REQ-027: true while the request runs
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  // REQ-025: null, { kind: 'offering' }, { kind: 'slot', slot } or { kind: 'new-slot' }
  const [editing, setEditing] = useState(null);

  // REQ-026: closes the dialog, unless a delete is still running.
  function closeDelete() {
    if (!deleting) setPending(null);
  }

  // REQ-026: runs the delete through the page; on failure keeps the dialog open and says why.
  async function confirmDelete() {
    setDeleting(true);
    try {
      if (pending.kind === 'offering') await onDeleteOffering();
      else await onDeleteSlot(pending.slot._id);
      setPending(null);
    } catch (error) {
      notify.error(`Could not delete it. ${getErrorMessage(error)}`);
    } finally {
      setDeleting(false);
    }
  }

  // REQ-027: publishes or unpublishes through the page; on failure says why.
  async function setPublication(isPublished) {
    setPublishing(true);
    try {
      await onSetPublication(isPublished);
      setConfirmUnpublish(false);
    } catch (error) {
      setConfirmUnpublish(false);
      notify.error(
        `Could not ${isPublished ? 'publish' : 'unpublish'} the offering. ${getErrorMessage(error)}`,
      );
    } finally {
      setPublishing(false);
    }
  }

  const slotActions = Boolean(onUpdateSlot || onDeleteSlot);
  const slotColumns = [
    { key: 'type', header: 'Type' },
    { key: 'groupNumber', header: 'Group number', align: 'right' },
    { key: 'day', header: 'Day' },
    { key: 'startTime', header: 'Start' },
    { key: 'endTime', header: 'End' },
    { key: 'room', header: 'Room' },
    { key: 'maxCapacity', header: 'Maximum capacity', align: 'right' },
    { key: 'assignedCount', header: 'Assigned students', align: 'right' },
    {
      key: 'remainingCapacity',
      header: 'Remaining capacity',
      align: 'right',
      render: (slot) => slot.remainingCapacity ?? 'Not available',
    },
    slotActions && {
      key: 'actions',
      header: 'Actions',
      render: (slot) => (
        <Stack direction="row" spacing={0.5} sx={{ whiteSpace: 'nowrap' }}>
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
              onClick={() => setPending({ kind: 'slot', slot })}
            >
              Delete
            </Button>
          )}
        </Stack>
      ),
    },
  ].filter(Boolean);

  return (
    <Stack component="section" aria-label={`Offering details: ${title}`} spacing={3}>
      <PageHeader
        title={title || 'Course offering'}
        description={
          term
            ? `Course offering in ${term.academicYear} ${term.season}, with its teaching groups and capacity.`
            : 'Course offering with its teaching groups and capacity.'
        }
        meta={<StatusChip status={offering.isPublished ? 'published' : 'unpublished'} />}
        actions={
          <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            {onUpdateOffering && (
              <Button variant="outlined" onClick={() => setEditing({ kind: 'offering' })}>
                Edit offering
              </Button>
            )}
            {onSetPublication && (
              <Button
                variant={offering.isPublished ? 'outlined' : 'contained'}
                loading={publishing && !confirmUnpublish}
                onClick={() =>
                  offering.isPublished ? setConfirmUnpublish(true) : setPublication(true)
                }
              >
                {offering.isPublished ? 'Unpublish' : 'Publish'}
              </Button>
            )}
            {onDeleteOffering && (
              <Button
                color="error"
                variant="outlined"
                onClick={() => setPending({ kind: 'offering' })}
              >
                Delete offering
              </Button>
            )}
          </Stack>
        }
      />

      <SectionCard icon={MenuBookOutlinedIcon}
        title="Offering"
        description="Who teaches it, who may take it, and the catalogue course."
      >
        <Stack spacing={2}>
          {!offering.isPublished && (
            <InlineAlert severity="info">
              This offering is unpublished and cannot be scheduled in this term.
            </InlineAlert>
          )}
          <Box sx={{ '& dt': { fontWeight: 700, fontSize: '0.875rem', color: 'text.primary' } }}>
            <DetailsList
              items={[
                {
                  label: 'Academic year and term',
                  value: term ? `${term.academicYear} — ${term.season}` : 'Not available',
                },
                { label: 'Assigned instructors', value: instructors.join(', ') || 'None assigned' },
                {
                  label: 'Eligible major / semester groups',
                  value: groupsText(eligibleGroups) || 'None',
                },
                { label: 'Course type', value: course?.type },
                { label: 'Credit hours', value: course?.creditHours },
                {
                  label: 'Lecture / tutorial / lab hours',
                  value: course
                    ? `${course.lectureHours} / ${course.tutorialHours} / ${course.labHours}`
                    : 'Not available',
                },
                { label: 'Catalogue majors', value: course?.majors?.join(', ') },
                { label: 'Recommended semesters', value: groupsText(course?.recommendedSemesters) },
                { label: 'Offering seasons', value: course?.offeringSeasons?.join(', ') },
                { label: 'Prerequisites', value: course?.prerequisites?.join(', ') || 'None' },
              ]}
            />
          </Box>
        </Stack>
      </SectionCard>

      <SectionCard icon={EventOutlinedIcon} title="Term dates" description="The academic term this offering belongs to.">
        <Box sx={{ '& dt': { fontWeight: 700, fontSize: '0.875rem', color: 'text.primary' } }}>
          <DetailsList
            items={[
              { label: 'Term start', value: formatDate(term?.termStart) },
              { label: 'Term end', value: formatDate(term?.termEnd) },
              { label: 'Teaching start', value: formatDate(term?.teachingStart) },
              { label: 'Teaching end', value: formatDate(term?.teachingEnd) },
              { label: 'Advising deadline', value: formatDate(term?.advisingDeadline) },
              { label: 'Swap deadline', value: formatDate(term?.swapDeadline) },
            ]}
          />
        </Box>
      </SectionCard>

      <SectionCard icon={GroupsOutlinedIcon}
        title="Lecture, tutorial and lab groups"
        description="Remaining capacity is calculated by the system."
        actions={
          onAddSlot && (
            <Button
              variant="outlined"
              startIcon={<AddOutlinedIcon />}
              onClick={() => setEditing({ kind: 'new-slot' })}
            >
              Add slot
            </Button>
          )
        }
        flush
      >
        <DataTable
          columns={slotColumns}
          rows={slots}
          dense
          emptyTitle="No teaching groups recorded"
          emptyDescription={
            onAddSlot
              ? 'Add a lecture, tutorial or lab slot so this offering can be scheduled.'
              : 'This offering has no lecture, tutorial or lab slots yet.'
          }
        />
      </SectionCard>

      {/* REQ-026: one confirmation dialog for both kinds of delete. */}
      <ConfirmDialog
        open={Boolean(pending)}
        title={pending?.kind === 'offering' ? 'Delete this offering?' : 'Delete this slot?'}
        description={
          pending?.kind === 'offering'
            ? `${title} and all its slots will be permanently deleted from this term. This cannot be undone.`
            : pending
              ? `The ${describeSlot(pending.slot)} will be permanently deleted. This cannot be undone.`
              : ''
        }
        confirmLabel="Delete"
        tone="error"
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={closeDelete}
      />

      {/* REQ-027: unpublishing hides the offering from scheduling, so it is confirmed first. */}
      <ConfirmDialog
        open={confirmUnpublish}
        title="Unpublish this offering?"
        description={`${title} will no longer appear in schedule creation, graduation planning or slot-change requests. It is refused if an active or processed schedule uses it. You can publish it again later.`}
        confirmLabel="Unpublish"
        tone="warning"
        loading={publishing}
        onConfirm={() => setPublication(false)}
        onClose={() => !publishing && setConfirmUnpublish(false)}
      />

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
    </Stack>
  );
}
