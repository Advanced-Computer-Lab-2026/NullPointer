import { useEffect, useRef, useState } from 'react';
import { Box, Button, MenuItem, Stack, TextField } from '@mui/material';
import dayjs from 'dayjs';
import { getFieldErrors } from '../../utils/formErrors';
import {
  createSlotChangeRequest,
  getSlotChangeOptions,
  listMySlotChangeRequests,
  withdrawSlotChangeRequest,
} from '../../api/slotChangeRequests';
import {
  PREFERENCE_NOTE_MAX as NOTE_MAX,
  ROLE_LABELS,
  SLOT_CHANGE_STATUS,
  SLOT_TYPE_LABELS,
} from '../../utils/constants';
import {
  ConfirmDialog,
  DataTable,
  DetailsList,
  ErrorState,
  FormDialog,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
  useUrlListState,
} from '../../ui';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';

// Formats a date as "6 Nov 2026, 14:00" (UI_GUIDE copy rules).
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

// "Monday 10:45-12:45, C5.201", with the group when known; '-' when the slot no longer exists.
const slotText = (slot) =>
  slot
    ? `${slot.day} ${slot.startTime}-${slot.endTime}, ${slot.room}${slot.groupNumber ? ` (group ${slot.groupNumber})` : ''}`
    : '-';

// The component name: Lecture, Tutorial or Lab.
const typeText = (type) => SLOT_TYPE_LABELS[type] ?? type;

const TRY_AGAIN = 'Something went wrong on our side. Try again in a moment.';

// Plain words for the student (UI_GUIDE copy rules). A reason the server gave on purpose, such as "The advising
// deadline has passed", is shown as it is. A developer text ("Route not found: GET /api/...") or a lost connection is
// replaced by a short sentence that says what to do next.
function friendlyError(error) {
  const message = error?.response?.data?.message;
  if (!message || /^route not found/i.test(message)) return TRY_AGAIN;
  return message;
}

// One option of the slot picker: course, component, time and room, and whether a request is already pending.
const optionText = (slot) =>
  `${slot.courseCode} ${typeText(slot.slotType)}, ${slotText(slot)}${slot.week ? `, week ${slot.week}` : ''}${
    slot.hasPendingRequest ? ' (request pending)' : ''
  }`;

// REQ-040 to 042: an advising student asks to change one slot of their Ready for Student Review schedule, follows the
// statuses and the Advisor or Coordinator responses, and withdraws a pending request. The student cannot change a
// slot directly; the server enforces every rule.
export default function SlotChangeRequestsPage() {
  const notify = useNotify();
  const { page, setPage } = useUrlListState({});

  const [optionsVersion, setOptionsVersion] = useState(0);
  const [optionsResult, setOptionsResult] = useState({ version: -1, data: null, error: '' });
  const [listVersion, setListVersion] = useState(0);
  const [listResult, setListResult] = useState({ key: '', items: [], meta: null, error: '' });
  const [selectedId, setSelectedId] = useState('');
  // Counts the row clicks, so a click scrolls to the details even when the same request is already open.
  const [scrollTick, setScrollTick] = useState(0);
  const detailsRef = useRef(null);

  // A click on a request slides the page down to its details card (the card opens under the list).
  useEffect(() => {
    if (scrollTick === 0) return;
    detailsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [scrollTick]);

  const [formOpen, setFormOpen] = useState(false);
  const [slotChoice, setSlotChoice] = useState('');
  const [note, setNote] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  // Loads the schedule's slots and whether a request can be made now; stale responses are ignored.
  useEffect(() => {
    let active = true;
    getSlotChangeOptions()
      .then((data) => {
        if (active) setOptionsResult({ version: optionsVersion, data, error: '' });
      })
      .catch((error) => {
        if (active)
          setOptionsResult({ version: optionsVersion, data: null, error: friendlyError(error) });
      });
    return () => {
      active = false;
    };
  }, [optionsVersion]);

  // Loads one page of my requests.
  useEffect(() => {
    let active = true;
    const key = `${page}|${listVersion}`;
    listMySlotChangeRequests({ page })
      .then(({ items, meta }) => {
        if (active) setListResult({ key, items: items ?? [], meta, error: '' });
      })
      .catch((error) => {
        if (active) setListResult({ key, items: [], meta: null, error: friendlyError(error) });
      });
    return () => {
      active = false;
    };
  }, [page, listVersion]);

  // Loading states and the selection are derived during render (no setState inside effects).
  const optionsLoading = optionsResult.version !== optionsVersion;
  const options = optionsLoading ? null : optionsResult.data;
  const listKey = `${page}|${listVersion}`;
  const listLoading = listResult.key !== listKey;
  const items = listLoading ? [] : listResult.items;
  const selected = items.find((item) => item._id === selectedId) ?? null;
  const slots = options?.slots ?? [];

  // Reloads the options and the list after a change.
  const reloadAll = () => {
    setOptionsVersion((v) => v + 1);
    setListVersion((v) => v + 1);
  };

  // Opens the request form with nothing chosen.
  const openForm = () => {
    setSlotChoice('');
    setNote('');
    setFieldErrors({});
    setFormError('');
    setFormOpen(true);
  };

  // REQ-040: sends the request; field errors stay in the form, other errors show at its top.
  const submit = async () => {
    const slot = slots.find((s) => String(s.slotId) === slotChoice);
    if (!slot) {
      setFieldErrors({ slotId: 'Choose the slot you want to change' });
      return;
    }
    setSaving(true);
    setFormError('');
    setFieldErrors({});
    try {
      await createSlotChangeRequest({
        offeringId: slot.offering,
        slotId: slot.slotId,
        preferenceNote: note,
      });
      notify.success('Slot-change request sent');
      setFormOpen(false);
      reloadAll();
    } catch (error) {
      const errors = getFieldErrors(error);
      setFieldErrors(errors);
      setFormError(errors.slotId || errors.preferenceNote ? '' : friendlyError(error));
      notify.error(
        errors.slotId || errors.preferenceNote
          ? 'Could not send. Check the highlighted fields.'
          : friendlyError(error),
      );
    } finally {
      setSaving(false);
    }
  };

  // REQ-042: withdraws the selected pending request after the confirmation, then reloads.
  const withdraw = async () => {
    setWithdrawing(true);
    try {
      await withdrawSlotChangeRequest(selected._id);
      notify.success('Slot-change request withdrawn');
    } catch (error) {
      notify.error(friendlyError(error));
    } finally {
      setWithdrawing(false);
      setWithdrawOpen(false);
      reloadAll();
    }
  };

  const columns = [
    { key: 'course', header: 'Course', render: (row) => row.courseCode },
    { key: 'type', header: 'Component', render: (row) => typeText(row.slotType) },
    { key: 'slot', header: 'Current slot', render: (row) => slotText(row.currentSlot) },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    { key: 'submitted', header: 'Submitted', render: (row) => formatDate(row.createdAt) },
  ];

  const responder = selected?.response?.decidedBy;

  return (
    <PageContainer>
      <PageHeader
        title="Slot-change requests"
        description="Ask your advisor to change one lecture, tutorial or lab slot while your schedule is ready for your review, and follow the answers."
        actions={
          <Button variant="contained" onClick={openForm} disabled={!options?.canRequest}>
            Request a slot change
          </Button>
        }
      />

      {optionsLoading && <LoadingState variant="list" rows={2} />}
      {!optionsLoading && optionsResult.error && (
        <ErrorState
          title="Could not load your schedule"
          message={optionsResult.error}
          onRetry={() => setOptionsVersion((v) => v + 1)}
        />
      )}
      {options && !options.canRequest && (
        <InlineAlert severity="info" title="You cannot request a slot change right now">
          {options.reason}.
        </InlineAlert>
      )}

      <SectionCard icon={ListAltOutlinedIcon}
        title="My requests"
        description="Select a request to see its details and the response."
      >
        {!listLoading && listResult.error ? (
          <ErrorState
            title="Could not load your requests"
            message={listResult.error}
            onRetry={() => setListVersion((v) => v + 1)}
          />
        ) : (
          <DataTable
            columns={columns}
            rows={items}
            loading={listLoading}
            meta={listLoading ? null : listResult.meta}
            onPageChange={setPage}
            onRowClick={(row) => {
              setSelectedId(row._id);
              setScrollTick((t) => t + 1);
            }}
            emptyTitle="No slot-change requests yet"
            emptyDescription="When your schedule is ready for your review, you can ask to change one slot here."
          />
        )}
      </SectionCard>

      {selected && (
        <Box ref={detailsRef} sx={{ scrollMarginTop: 2 }}>
          <SectionCard icon={SwapHorizOutlinedIcon}
            title={`${selected.courseCode} ${typeText(selected.slotType)}`}
            description="The slot you asked to change and the Advisor or Coordinator response."
            actions={
              <Stack direction="row" spacing={1}>
                <Button onClick={() => setSelectedId('')}>Close</Button>
                {selected.status === SLOT_CHANGE_STATUS.PENDING && (
                  <Button color="error" variant="outlined" onClick={() => setWithdrawOpen(true)}>
                    Withdraw request
                  </Button>
                )}
              </Stack>
            }
          >
            <DetailsList
              columns={3}
              items={[
                { label: 'Status', value: <StatusChip status={selected.status} /> },
                { label: 'Current slot', value: slotText(selected.currentSlot) },
                { label: 'Submitted', value: formatDate(selected.createdAt) },
                { label: 'Your preference note', value: selected.preferenceNote },
                {
                  label: 'Responded by',
                  value: responder
                    ? `${responder.fullName} (${ROLE_LABELS[responder.role] ?? responder.role})`
                    : '',
                },
                {
                  label: 'Responded',
                  value: selected.response?.decidedAt
                    ? formatDate(selected.response.decidedAt)
                    : '',
                },
                { label: 'Response', value: selected.response?.note },
                {
                  label: 'Replacement slot',
                  value: selected.response?.replacementSlot
                    ? slotText(selected.response.replacementSlot)
                    : '',
                },
              ]}
            />
          </SectionCard>
        </Box>
      )}

      <FormDialog
        open={formOpen}
        title="Request a slot change"
        submitLabel="Send request"
        loading={saving}
        error={formError}
        onClose={() => setFormOpen(false)}
        onSubmit={submit}
      >
        <TextField
          select
          label="Slot to change"
          required
          value={slotChoice}
          onChange={(e) => {
            setSlotChoice(e.target.value);
            setFieldErrors((f) => ({ ...f, slotId: undefined }));
          }}
          error={Boolean(fieldErrors.slotId)}
          helperText={
            fieldErrors.slotId ??
            'Your advisor chooses the replacement. You cannot change the slot yourself.'
          }
        >
          {slots.map((slot) => (
            <MenuItem
              key={String(slot.slotId)}
              value={String(slot.slotId)}
              disabled={slot.hasPendingRequest}
            >
              {optionText(slot)}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          label="Preference note (optional)"
          multiline
          minRows={3}
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
          error={Boolean(fieldErrors.preferenceNote)}
          helperText={
            fieldErrors.preferenceNote ??
            `You may mention a preferred group or day. ${note.length}/${NOTE_MAX}`
          }
        />
      </FormDialog>

      <ConfirmDialog
        open={withdrawOpen && Boolean(selected)}
        title="Withdraw this slot-change request?"
        description={
          selected
            ? `Your request to change your ${selected.courseCode} ${typeText(selected.slotType).toLowerCase()} slot is closed and your advisor is told. You can send a new request while your schedule is ready for your review.`
            : ''
        }
        confirmLabel="Withdraw request"
        tone="error"
        loading={withdrawing}
        onClose={() => setWithdrawOpen(false)}
        onConfirm={withdraw}
      />
    </PageContainer>
  );
}
