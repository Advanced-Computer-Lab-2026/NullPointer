import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  ButtonBase,
  Chip,
  FormHelperText,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutlineOutlined';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import { getErrorMessage } from '../../api/http';
import { getFieldErrors } from '../../utils/formErrors';
import { getSwapTerms } from '../../api/swapDestinations';
import {
  getEligibleSwapGroups,
  getMySwapEntry,
  joinSwapMarket,
  updateMySwapEntry,
} from '../../api/swapMarket';
import WeeklySchedule from '../../components/WeeklySchedule';
import { toScheduleSessions } from '../../utils/swapSessions';
import {
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  useNotify,
  useUrlListState,
} from '../../ui';
import { palette } from '../../ui/themeVars';
import useLoad from '../dashboard/useLoad';
import {
  MAX_CHOICES,
  groupLabel,
  move,
  reorder,
  termLabel,
  weekHint,
  when,
} from './studentSwapOptions';

// Loads what the form needs for one term: the eligible groups and my entry in that term (if any).
async function loadTerm(term) {
  const [groups, entry] = await Promise.all([
    getEligibleSwapGroups(term),
    getMySwapEntry({ term }),
  ]);
  return { groups, entry };
}

// One group in the list. The whole row shows its week on the right; the end of the row says what it is to the
// student: their own group, their choice number, or an add button.
function GroupRow({ group, label, selected, onSelect, end }) {
  return (
    <Box
      sx={(t) => ({
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        pr: 1,
        borderRadius: 1,
        border: '1px solid',
        borderColor: selected ? palette(t).primary.main : 'transparent',
        bgcolor: selected ? 'action.selected' : 'transparent',
        '&:hover': { bgcolor: selected ? 'action.selected' : 'action.hover' },
      })}
    >
      <ButtonBase
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Show the week of ${label}`}
        sx={{
          flex: 1,
          justifyContent: 'flex-start',
          textAlign: 'left',
          py: 1.1,
          pl: 1.5,
          minWidth: 0,
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600, fontSize: 14 }} noWrap>
            {label}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
            {weekHint(group.sessions)}
          </Typography>
        </Box>
      </ButtonBase>
      {end}
    </Box>
  );
}

// What one ranked row shows: the drag handle, the rank, the group, Auto switch and remove. Used for the row in the list
// and for the lifted copy that follows the pointer while dragging (`overlay`, not interactive).
function ChoiceRowBody({
  rank,
  label,
  choice,
  handle,
  onSelect,
  onAuto,
  onRemove,
  overlay = false,
}) {
  return (
    <>
      {handle ?? (
        <Box sx={{ display: 'grid', placeItems: 'center', width: 34, color: 'text.secondary' }}>
          <DragIndicatorIcon fontSize="small" />
        </Box>
      )}
      <Typography
        component="span"
        sx={(t) => ({
          fontFamily: t.typography.fontFamilyMono,
          fontWeight: 700,
          fontSize: 13,
          color: 'primary.main',
          width: 22,
        })}
      >
        {rank}
      </Typography>
      <ButtonBase
        onClick={onSelect}
        disabled={overlay}
        tabIndex={overlay ? -1 : 0}
        sx={{ flex: 1, justifyContent: 'flex-start', minWidth: 0, py: 0.75 }}
        aria-label={overlay ? undefined : `Show the week of ${label}`}
      >
        <Typography sx={{ fontWeight: 600, fontSize: 14 }} noWrap>
          {label}
        </Typography>
      </ButtonBase>
      <Tooltip title={overlay ? '' : 'Move without confirmation'}>
        <Stack direction="row" sx={{ alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
            Auto switch
          </Typography>
          <Switch
            size="small"
            checked={choice.autoAccept}
            disabled={overlay}
            slotProps={{
              input: overlay ? { tabIndex: -1 } : { 'aria-label': `Auto switch for ${label}` },
            }}
            onChange={(e) => onAuto?.(e.target.checked)}
          />
        </Stack>
      </Tooltip>
      <Tooltip title={overlay ? '' : 'Remove'}>
        <span>
          <IconButton
            size="small"
            aria-label={overlay ? undefined : `Remove ${label}`}
            tabIndex={overlay ? -1 : 0}
            onClick={onRemove}
            sx={{ color: 'text.secondary' }}
          >
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
    </>
  );
}

const rowSx = () => ({
  display: 'flex',
  alignItems: 'center',
  gap: 0.5,
  pl: 0.25,
  pr: 0.5,
  py: 0.25,
  borderRadius: 1,
  border: '1px solid',
  borderColor: 'divider',
  bgcolor: 'background.paper',
});

// One sortable row. The whole row can be dragged with the mouse or a finger (after a few pixels, so a tap on the
// switch or the bin is still a tap); the handle is the keyboard way in: Space picks the row up, the arrows move it,
// Space drops it. The arrow keys alone on the handle also move it one place.
function SortableChoice({ choice, index, label, choices, onChange, onSelect }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: choice.templateId });
  return (
    <Box
      ref={setNodeRef}
      role="listitem"
      onPointerDown={listeners?.onPointerDown}
      sx={(t) => ({
        ...rowSx(t),
        position: 'relative',
        touchAction: 'none',
        cursor: 'grab',
        transform: CSS.Translate.toString(transform),
        transition,
        ...(isDragging && {
          borderStyle: 'dashed',
          borderColor: palette(t).primary.main,
          bgcolor: 'action.hover',
          '& > *': { opacity: 0.25 },
        }),
      })}
    >
      <ChoiceRowBody
        rank={index + 1}
        label={label}
        choice={choice}
        handle={
          <Tooltip title="Drag to reorder">
            <IconButton
              ref={setActivatorNodeRef}
              {...attributes}
              size="small"
              aria-label={`Reorder ${label}: drag, or press the up and down arrow keys`}
              aria-roledescription="sortable"
              sx={{ cursor: 'grab', color: 'text.secondary', touchAction: 'none' }}
              onKeyDown={(e) => {
                listeners?.onKeyDown?.(e);
                if (!isDragging && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                  e.preventDefault();
                  onChange(move(choices, index, e.key === 'ArrowUp' ? -1 : 1));
                }
              }}
            >
              <DragIndicatorIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        }
        onSelect={() => onSelect(choice.templateId)}
        onAuto={(on) =>
          onChange(choices.map((c, i) => (i === index ? { ...c, autoAccept: on } : c)))
        }
        onRemove={() => onChange(choices.filter((_, i) => i !== index))}
      />
    </Box>
  );
}

// The ranked choices (dnd-kit): the other rows slide out of the way while one is dragged, a lifted copy follows the
// pointer, and it settles into its new place on drop. Screen readers hear where the group is picked up, moved and
// dropped.
function ChoiceList({ choices, labelOf, onChange, onSelect }) {
  const [activeId, setActiveId] = useState(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  if (choices.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
        No groups yet. Pick a group on the left and add it.
      </Typography>
    );
  }
  const ids = choices.map((c) => c.templateId);
  const place = (id) => ids.indexOf(id) + 1;
  const announcements = {
    onDragStart: ({ active }) => `Picked up ${labelOf(active.id)}, choice ${place(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over ? `${labelOf(active.id)} is now at place ${place(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over ? `${labelOf(active.id)} dropped at place ${place(over.id)}.` : undefined,
    onDragCancel: ({ active }) =>
      `Cancelled. ${labelOf(active.id)} stays at place ${place(active.id)}.`,
  };
  const active = choices.find((c) => c.templateId === activeId);
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToParentElement]}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            'Press Space to pick the group up, the up and down arrow keys to move it, Space to drop it or Escape to cancel.',
        },
      }}
      onDragStart={({ active: a }) => setActiveId(a.id)}
      onDragCancel={() => setActiveId(null)}
      onDragEnd={({ active: a, over }) => {
        setActiveId(null);
        if (over && a.id !== over.id) {
          onChange(reorder(choices, ids.indexOf(a.id), ids.indexOf(over.id)));
        }
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <Stack role="list" aria-label="Your ranked groups" spacing={0.75}>
          {choices.map((choice, index) => (
            <SortableChoice
              key={choice.templateId}
              choice={choice}
              index={index}
              label={labelOf(choice.templateId)}
              choices={choices}
              onChange={onChange}
              onSelect={onSelect}
            />
          ))}
        </Stack>
      </SortableContext>
      <DragOverlay>
        {active ? (
          <Box
            aria-hidden
            sx={(t) => ({
              ...rowSx(t),
              cursor: 'grabbing',
              borderColor: palette(t).primary.main,
              boxShadow: t.shadows[8],
              transform: 'scale(1.02)',
            })}
          >
            <ChoiceRowBody
              overlay
              rank={place(active.templateId)}
              label={labelOf(active.templateId)}
              choice={active}
            />
          </Box>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

// Sprint 3, Smart Swap Marketplace, SM-01 and SM-02. On the left the groups with exactly the student's courses (their
// own first) and, under them, the student's ranked choices with the Join button. On the right the week of the group
// the student is looking at, with the one action for it (add or remove). With a searching entry the same page edits
// it. Matching runs as soon as the entry is saved, so the student lands on My swap with Searching or Match found.
export default function JoinSwapMarketPage() {
  const notify = useNotify();
  const navigate = useNavigate();
  const { values, setValue } = useUrlListState({ term: '' });
  const [draft, setDraft] = useState({ key: '', choices: [] });
  const [viewed, setViewed] = useState({ key: '', templateId: 'current' });
  const [fieldError, setFieldError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const terms = useLoad(getSwapTerms, 'swap-terms');
  const termList = terms.data ?? [];
  const termId = termList.find((t) => t._id === values.term)?._id ?? termList[0]?._id ?? '';
  const details = useLoad(() => loadTerm(termId), `swap-join:${termId}`, { skip: !termId });

  const groups = details.data?.groups ?? null;
  const entry = details.data?.entry ?? null;
  const editing = entry?.status === 'searching';
  const onHold = entry?.status === 'on_hold';
  const destinations = groups?.destinations ?? [];
  const currentGroup = groups?.currentGroup;
  const byTemplate = new Map(destinations.map((g) => [g.templateId, g]));
  const labelOf = (templateId) => groupLabel(byTemplate.get(templateId), currentGroup);

  // The ranking belongs to one term and one version of the entry; it starts from the saved ranking when editing.
  const draftKey = `${termId}|${entry?._id ?? 'new'}|${entry?.updatedAt ?? ''}`;
  const saved = editing
    ? entry.preferences
        .filter((p) => byTemplate.has(p.templateId))
        .map((p) => ({ templateId: p.templateId, autoAccept: p.autoAccept }))
    : [];
  const choices = draft.key === draftKey ? draft.choices : saved;
  const setChoices = (next) => {
    setDraft({ key: draftKey, choices: next });
    setFieldError('');
  };

  let blocker = null;
  if (groups?.deadlinePassed) blocker = 'deadline';
  else if (onHold) blocker = 'onHold';
  else if (groups?.hasOpenSwapRequest) blocker = 'openRequest';
  else if (groups && !groups.scheduleProcessed) blocker = 'notProcessed';
  else if (groups && destinations.length === 0) blocker = 'noGroups';
  const canEdit = Boolean(groups) && !blocker;

  const viewedKey = viewed.key === termId ? viewed.templateId : 'current';
  const viewedGroup = byTemplate.get(viewedKey) ?? currentGroup ?? null;
  const viewingCurrent = viewedKey === 'current' || !byTemplate.has(viewedKey);
  const view = (templateId) => setViewed({ key: termId, templateId });
  const rankOf = (templateId) => choices.findIndex((c) => c.templateId === templateId) + 1;

  const add = (templateId) => {
    if (choices.length >= MAX_CHOICES || rankOf(templateId)) return;
    setChoices([...choices, { templateId, autoAccept: false }]);
    view(templateId);
  };
  const remove = (templateId) => setChoices(choices.filter((c) => c.templateId !== templateId));

  const submit = async (event) => {
    event.preventDefault();
    setFormError('');
    if (choices.length === 0) {
      setFieldError('Add at least one group');
      return;
    }
    setSaving(true);
    try {
      const result = editing
        ? await updateMySwapEntry({ preferences: choices })
        : await joinSwapMarket({ term: termId, preferences: choices });
      // Matching runs as soon as the entry is saved, so the reply can already be a match or even a finished swap.
      let message = 'You joined the swap marketplace. We are searching for a match';
      if (editing) message = 'Your groups were saved. We keep searching for a match';
      if (result?.displayStatus === 'match_found')
        message = 'A match was found. Open it to confirm or decline';
      if (result?.displayStatus === 'waiting_for_others')
        message = 'A match was found and Auto switch confirmed it. We wait for the others';
      if (result?.displayStatus === 'completed')
        message = `Swapped at once: you are now in group ${result.currentMatch?.toGroup}`;
      notify.success(message);
      navigate('/swap-market');
    } catch (error) {
      const errors = getFieldErrors(error);
      if (errors.preferences) setFieldError(errors.preferences);
      else setFormError(getErrorMessage(error));
      notify.error(
        errors.preferences ? 'Could not save. Check your groups.' : getErrorMessage(error),
      );
    } finally {
      setSaving(false);
    }
  };

  if (terms.loading) {
    return <LoadingState header={{ meta: 2 }} sections={['list', 'timetable']} />;
  }

  // What the student can do with the group they are looking at, shown above its week.
  let previewAction = null;
  if (viewingCurrent) {
    previewAction = null;
  } else if (canEdit && rankOf(viewedKey)) {
    previewAction = (
      <Button variant="outlined" onClick={() => remove(viewedKey)}>
        Remove from my choices
      </Button>
    );
  } else if (canEdit) {
    previewAction = (
      <Button
        variant="contained"
        startIcon={<AddCircleOutlineIcon />}
        disabled={choices.length >= MAX_CHOICES}
        onClick={() => add(viewedKey)}
      >
        {choices.length >= MAX_CHOICES
          ? 'You have 3 choices'
          : `Add as choice ${choices.length + 1}`}
      </Button>
    );
  }

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title={editing ? 'Edit my swap choices' : 'Join the swap marketplace'}
        description="Pick up to three groups you would move to. We find a swap and ask you before anything changes."
        meta={
          groups ? (
            <>
              <Chip size="small" variant="outlined" label={termLabel(groups.term)} />
              <Chip
                size="small"
                variant="outlined"
                label={`Swap deadline ${when(groups.term.swapDeadline)}`}
              />
            </>
          ) : null
        }
        actions={
          termList.length > 1 ? (
            <TextField
              select
              size="small"
              label="Term"
              value={termId}
              onChange={(e) => setValue('term', e.target.value)}
              sx={{ minWidth: 220 }}
            >
              {termList.map((t) => (
                <MenuItem key={t._id} value={t._id}>
                  {termLabel(t)} (Group {t.groupNumber})
                </MenuItem>
              ))}
            </TextField>
          ) : null
        }
      />

      {terms.error && (
        <ErrorState
          title="Could not load your terms"
          message={terms.error}
          onRetry={terms.reload}
        />
      )}

      {!terms.error && termList.length === 0 && (
        <EmptyState
          title="No schedule to swap yet"
          description="The swap marketplace needs a processed schedule. You can join once your Coordinator assigns you to a group."
        />
      )}

      {details.loading && <LoadingState variant="sections" sections={['list', 'timetable']} />}
      {details.error && (
        <ErrorState
          title="Could not load this term"
          message={details.error}
          onRetry={details.reload}
        />
      )}

      {blocker === 'deadline' && (
        <InlineAlert severity="warning" title="The swap deadline has passed">
          Swaps for {termLabel(groups.term)} closed on {when(groups.term.swapDeadline)}. You can no
          longer join or change your groups.
        </InlineAlert>
      )}
      {blocker === 'onHold' && (
        <InlineAlert
          severity="info"
          title="Your entry is part of a match"
          action={
            <Button component={RouterLink} to="/swap-market" size="small">
              Open my swap
            </Button>
          }
        >
          While a match waits for confirmations your groups cannot change. You can confirm, decline
          or withdraw from My swap.
        </InlineAlert>
      )}
      {blocker === 'openRequest' && (
        <InlineAlert
          severity="info"
          title="You have an open swap request"
          action={
            <Button component={RouterLink} to="/swap-requests" size="small">
              Open my swap requests
            </Button>
          }
        >
          A student can either have a manual swap request or be in the marketplace. Withdraw your
          request first if you want the system to find a match for you.
        </InlineAlert>
      )}
      {blocker === 'notProcessed' && (
        <InlineAlert severity="info" title="Your schedule is not processed yet">
          You can join once your schedule for {termLabel(groups.term)} is processed.
        </InlineAlert>
      )}
      {blocker === 'noGroups' && (
        <EmptyState
          title="No group to swap with"
          description="No other group in this term has exactly your courses, so the marketplace cannot find you a swap."
        />
      )}

      {groups && currentGroup && (
        <Box
          component="form"
          onSubmit={submit}
          noValidate
          sx={{
            display: 'grid',
            gap: 4,
            gridTemplateColumns: { xs: '1fr', lg: '340px minmax(0, 1fr)' },
            alignItems: 'start',
          }}
        >
          <Stack spacing={3}>
            <Stack spacing={1.25}>
              <Stack
                direction="row"
                sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}
              >
                <Typography variant="overline" color="text.secondary">
                  Groups with your courses
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {`${destinations.length + 1} groups`}
                </Typography>
              </Stack>
              <Stack
                role="group"
                aria-label="Groups with your courses"
                spacing={0.5}
                sx={(t) => ({
                  p: 0.5,
                  borderRadius: 1,
                  border: '1.5px dashed',
                  borderColor: palette(t).seam ?? palette(t).divider,
                  // Four groups fit; more scroll inside the list. On a short window the list gets shorter too.
                  maxHeight: { xs: 268, lg: 'min(268px, max(136px, calc(100vh - 560px)))' },
                  overflowY: 'auto',
                  overscrollBehavior: 'contain',
                })}
              >
                <GroupRow
                  group={currentGroup}
                  label={`Group ${currentGroup.groupNumber}`}
                  selected={viewingCurrent}
                  onSelect={() => view('current')}
                  end={<Chip size="small" variant="outlined" label="Yours" />}
                />
                {destinations.map((group) => {
                  const rank = rankOf(group.templateId);
                  const label = groupLabel(group, currentGroup);
                  let end = null;
                  if (rank) end = <Chip size="small" color="primary" label={`Choice ${rank}`} />;
                  else if (canEdit)
                    end = (
                      <Tooltip title={choices.length >= MAX_CHOICES ? 'You have 3 choices' : 'Add'}>
                        <span>
                          <IconButton
                            size="small"
                            color="primary"
                            aria-label={`Add ${label}`}
                            disabled={choices.length >= MAX_CHOICES}
                            onClick={() => add(group.templateId)}
                          >
                            <AddCircleOutlineIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    );
                  return (
                    <GroupRow
                      key={group.templateId}
                      group={group}
                      label={label}
                      selected={viewedKey === group.templateId}
                      onSelect={() => view(group.templateId)}
                      end={end}
                    />
                  );
                })}
              </Stack>
            </Stack>

            {canEdit && (
              <Stack spacing={1}>
                <Stack
                  direction="row"
                  sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}
                >
                  <Typography variant="overline" color="text.secondary">
                    My choices
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {`${choices.length} of ${MAX_CHOICES} · first = most wanted`}
                  </Typography>
                </Stack>
                {formError && <InlineAlert severity="error">{formError}</InlineAlert>}
                <ChoiceList
                  choices={choices}
                  labelOf={labelOf}
                  onChange={setChoices}
                  onSelect={view}
                />
                {fieldError && <FormHelperText error>{fieldError}</FormHelperText>}
                <Stack direction="row" spacing={1} sx={{ pt: 1 }}>
                  <Button type="submit" variant="contained" loading={saving} sx={{ flex: 1 }}>
                    {editing ? 'Save changes' : 'Join marketplace'}
                  </Button>
                  <Button onClick={() => navigate('/swap-market')} disabled={saving}>
                    Cancel
                  </Button>
                </Stack>
              </Stack>
            )}
          </Stack>

          <Stack spacing={1.5} sx={{ minWidth: 0 }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
            >
              <Box>
                <Typography variant="h6" component="h2">
                  {viewingCurrent
                    ? `Group ${currentGroup.groupNumber}, your group now`
                    : groupLabel(viewedGroup, currentGroup)}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {weekHint(viewedGroup.sessions)} · a swap moves your whole week
                </Typography>
              </Box>
              {previewAction}
            </Stack>
            <WeeklySchedule sessions={toScheduleSessions(viewedGroup.sessions)} />
          </Stack>
        </Box>
      )}
    </PageContainer>
  );
}
