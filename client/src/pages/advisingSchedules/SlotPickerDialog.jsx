import { useEffect, useState } from 'react';
import { Box, Button, Stack, Tooltip, Typography } from '@mui/material';
import { getOfferingSlots } from '../../api/advisingSchedules';
import { getErrorMessage } from '../../api/http';
import { clashesWith } from '../../utils/draftSchedule';
import { SLOT_TYPE_LABELS, SLOT_TYPE_ORDER } from '../../utils/scheduleConstants';
import { DataTable, FormDialog, InlineAlert, StatusChip } from '../../ui';

const typeLabel = (type) => SLOT_TYPE_LABELS[type] ?? type;

// "1 weekly lecture, 1 every-other-week lab" from the course's session plan (2 hours = 1 session).
function needsText(needs) {
  if (!needs) return '';
  const parts = SLOT_TYPE_ORDER.flatMap((type) => {
    const { weekly = 0, alternating = 0 } = needs[type] ?? {};
    const label = typeLabel(type).toLowerCase();
    return [
      weekly ? `${weekly} weekly ${label}${weekly > 1 ? 's' : ''}` : null,
      alternating ? `${alternating} every-other-week ${label}${alternating > 1 ? 's' : ''}` : null,
    ].filter(Boolean);
  });
  return parts.length ? `This course needs ${parts.join(', ')}.` : '';
}

// REQ-075: select a course and see every lecture, tutorial and lab slot with the seats left (read fresh).
// REQ-076: assign a slot. REQ-077: change an assigned slot (`replacing` = the slot to replace).
// REQ-078: remove a slot. Changes go into the editor and are saved with "Save draft", which takes the seats.
export default function SlotPickerDialog({
  open,
  studentId,
  offeringId,
  replacing,
  picks,
  sessions,
  editable,
  onClose,
  onAssign,
  onRemove,
  onReplace,
}) {
  const [state, setState] = useState({ loading: true, data: null, error: '' });

  // The editor mounts this dialog with a new key for every course it opens, so it always starts loading.
  useEffect(() => {
    if (!open || !offeringId) return undefined;
    let active = true;
    getOfferingSlots(studentId, offeringId)
      .then((data) => active && setState({ loading: false, data, error: '' }))
      .catch(
        (err) => active && setState({ loading: false, data: null, error: getErrorMessage(err) }),
      );
    return () => {
      active = false;
    };
  }, [open, studentId, offeringId]);

  const { loading, data, error } = state;
  const picked = new Set(picks.filter((p) => p.offeringId === offeringId).map((p) => p.slotId));
  const changing = replacing ? data?.slots.find((s) => s.id === replacing.slotId) : null;
  const rows = (data?.slots ?? []).filter((s) => !replacing || s.type === replacing.type);

  // Why a slot cannot be picked now, or '' when it can.
  const blockedBy = (slot) => {
    if (slot.isFull && !slot.isAssigned) return 'No seats left in this slot';
    const clash = clashesWith(sessions, slot, replacing?.slotId);
    return clash.length
      ? `Overlaps with ${clash.map((s) => `${s.courseCode} ${typeLabel(s.type).toLowerCase()}`).join(', ')}`
      : '';
  };

  const action = (slot) => {
    if (!editable) return null;
    if (picked.has(slot.id)) {
      return replacing ? (
        <Typography variant="body2" color="textSecondary">
          Current slot
        </Typography>
      ) : (
        <Button size="small" onClick={() => onRemove(slot.id)}>
          Remove
        </Button>
      );
    }
    const reason = blockedBy(slot);
    const button = replacing ? (
      <Button
        size="small"
        variant="contained"
        disabled={Boolean(reason)}
        onClick={() => onReplace(replacing.slotId, offeringId, slot.id)}
      >
        Switch to this
      </Button>
    ) : (
      <Button
        size="small"
        variant="outlined"
        disabled={Boolean(reason)}
        onClick={() => onAssign(offeringId, slot.id)}
      >
        Assign
      </Button>
    );
    return reason ? (
      <Tooltip title={reason}>
        <span>{button}</span>
      </Tooltip>
    ) : (
      button
    );
  };

  const columns = [
    { key: 'type', header: 'Type', render: (s) => `${typeLabel(s.type)} ${s.groupNumber}` },
    { key: 'time', header: 'Day and time', render: (s) => `${s.day} ${s.startTime}–${s.endTime}` },
    { key: 'room', header: 'Room' },
    {
      key: 'seats',
      header: 'Seats left',
      render: (s) =>
        s.isFull ? (
          <StatusChip status="full" label={`Full (${s.maxCapacity})`} />
        ) : (
          `${s.remainingCapacity} of ${s.maxCapacity}`
        ),
    },
    { key: 'action', header: '', align: 'right', render: action },
  ];

  const title = data
    ? replacing
      ? `Change ${data.offering.code} ${typeLabel(replacing.type).toLowerCase()}`
      : `${data.offering.code} ${data.offering.name}`
    : 'Course slots';

  return (
    <FormDialog
      open={open}
      title={title}
      onClose={onClose}
      onSubmit={onClose}
      submitLabel="Done"
      maxWidth="md"
    >
      {error ? (
        <InlineAlert severity="error">{error}</InlineAlert>
      ) : (
        <Stack spacing={1.5}>
          {data && (
            <Typography variant="body2" color="textSecondary">
              {replacing && changing
                ? `Now: ${typeLabel(changing.type)} ${changing.groupNumber}, ${changing.day} ${changing.startTime}. Pick the new slot.`
                : `${data.offering.creditHours} credit hours. ${needsText(data.needs)}`}
            </Typography>
          )}
          <Box sx={{ mx: -1 }}>
            <DataTable
              dense
              columns={columns}
              rows={rows}
              getRowId={(s) => s.id}
              loading={loading}
              emptyTitle="No slots"
              emptyDescription="This course has no slots of this type in this term."
            />
          </Box>
          {editable && (
            <Typography variant="caption" color="textSecondary">
              Seats are taken when you save the draft. If someone takes the last seat first, saving
              tells you which slot is full.
            </Typography>
          )}
        </Stack>
      )}
    </FormDialog>
  );
}
