import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Button,
  FormControlLabel,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { getErrorMessage } from '../api/http';
import WeeklySchedule from './WeeklySchedule';
import { SLOT_TYPES, SLOT_TYPE_LABELS } from '../utils/constants';
import {
  KIND_LABELS,
  availableModes,
  clashList,
  courseProgress,
  findClash,
  needsAlternating,
  overPickedSessions,
  partnerSuggestions,
  placedSessions,
  remainingWork,
  slotLabel,
  slotUsability,
  toRequestCourses,
} from '../utils/scheduleTemplate';
import { EmptyState, FormDialog, InlineAlert, SectionCard, StatusChip } from '../ui';

const MODE_LABELS = {
  weekly: 'Weekly',
  A: 'Every other week - Week A',
  B: 'Every other week - Week B',
};

const MODE_SHORT = { weekly: 'Weekly', A: 'Week A', B: 'Week B' };

// Chip text such as "Lecture: 1/1 weekly + 0/1 every other week".
function requirementText(plan, progress, type) {
  const parts = ['weekly', 'alternating']
    .filter((kind) => plan[type][kind] > 0)
    .map((kind) => `${progress[type][kind]}/${plan[type][kind]} ${KIND_LABELS[kind]}`);
  return `${SLOT_TYPE_LABELS[type]}: ${parts.join(' + ')}`;
}

// True when a session type has exactly the sessions its plan needs.
function isTypeDone(plan, progress, type) {
  return (
    progress[type].weekly === plan[type].weekly &&
    progress[type].alternating === plan[type].alternating
  );
}

// One slot of a course as a responsive row: what and when on the left, how it is used on the right. On a phone the
// choice drops under the details, so the row never needs sideways scrolling.
function SlotRow({ course, slot, picks, placed, onPick, readOnly }) {
  const mode = picks[slot._id] ?? '';
  const allowAlternating = course.plan?.[slot.type].alternating > 0;
  const modes = allowAlternating ? ['weekly', 'A', 'B'] : ['weekly'];
  const open = availableModes(course, slot, picks);
  const quotaFull = !readOnly && !mode && !modes.some((m) => open.includes(m));
  const helperId = `quota-${slot._id}`;
  const usability =
    !mode && !readOnly && !quotaFull ? slotUsability(course, slot, picks, placed, modes) : null;
  const clashing = usability?.clash;
  const canShare = clashing && usability.usable.length > 0;

  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={{ xs: 1, sm: 2 }}
      sx={{
        py: 1.5,
        px: 1,
        alignItems: { sm: 'center' },
        borderTop: 1,
        borderColor: 'divider',
        bgcolor: mode ? 'action.selected' : undefined,
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography id={`slot-${slot._id}`} variant="body2" sx={{ fontWeight: 600 }}>
          {SLOT_TYPE_LABELS[slot.type]}: {slot.day} {slot.startTime}-{slot.endTime}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Room {slot.room} -{' '}
          {slot.remainingCapacity > 0 ? (
            `${slot.remainingCapacity} seats left`
          ) : (
            <Box component="span" sx={{ color: 'error.main' }}>
              Full
            </Box>
          )}
        </Typography>
        {clashing && !canShare && (
          <Typography variant="caption" color="warning.main" display="block">
            Clashes with {slotLabel(clashing.courseCode, clashing.slot)}
          </Typography>
        )}
        {canShare && (
          <Typography variant="caption" color="text.secondary" display="block">
            Shares this time with {clashing.courseCode}
            {clashing.week ? ` (Week ${clashing.week})` : ''}: can be used as{' '}
            {usability.usable.map((m) => MODE_SHORT[m]).join(' or ')}
          </Typography>
        )}
      </Box>
      <TextField
        select
        size="small"
        label="Use as"
        value={mode}
        disabled={readOnly || quotaFull}
        helperText={quotaFull ? `Enough ${slot.type} slots picked` : undefined}
        onChange={(e) => onPick(slot._id, e.target.value)}
        sx={{ width: { xs: '100%', sm: 'auto' }, flexBasis: { sm: '40%' }, flexShrink: 0 }}
        slotProps={{
          // The choice is named after its slot ("Use as Lecture: Saturday 08:15-09:45"), not only "Use as".
          select: {
            displayEmpty: true,
            SelectDisplayProps: {
              'aria-labelledby': `use-as-${slot._id} slot-${slot._id}`,
              'aria-describedby': quotaFull ? helperId : undefined,
            },
          },
          inputLabel: { shrink: true, id: `use-as-${slot._id}` },
          formHelperText: { id: helperId },
        }}
      >
        <MenuItem value="">Not used</MenuItem>
        {modes.map((m) => (
          <MenuItem
            key={m}
            value={m}
            disabled={m !== mode && (!open.includes(m) || Boolean(findClash(slot, m, placed)))}
          >
            {MODE_LABELS[m]}
          </MenuItem>
        ))}
      </TextField>
    </Stack>
  );
}

// One course with its required sessions and the slots the Coordinator can pick.
function CourseBlock({ course, groupNumber, picks, placed, onPick, onFindPartner, readOnly }) {
  const progress = courseProgress(course, picks);
  const typesNeeded = course.plan
    ? SLOT_TYPES.filter((t) => course.plan[t].weekly + course.plan[t].alternating > 0)
    : [];

  return (
    <Box component="article" sx={{ pb: 3 }}>
      <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
        <Box component="span" sx={(t) => ({ fontFamily: t.typography.fontFamilyMono })}>
          {course.courseCode}
        </Box>{' '}
        - {course.courseName}
      </Typography>
      {course.hours && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Weekly hours: lecture {course.hours.lecture}, tutorial {course.hours.tutorial}, lab{' '}
          {course.hours.lab}
        </Typography>
      )}

      <Stack spacing={1} sx={{ mb: 1 }}>
        {!course.plan && (
          <InlineAlert severity="warning">
            Lecture, tutorial and lab hours are missing in the course catalogue, so this course
            cannot be checked or published yet.
          </InlineAlert>
        )}

        {course.plan && (
          <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            {typesNeeded.map((type) => (
              <StatusChip
                key={type}
                status={isTypeDone(course.plan, progress, type) ? 'completed' : 'pending'}
                label={requirementText(course.plan, progress, type)}
              />
            ))}
          </Stack>
        )}

        {needsAlternating(course) && !readOnly && (
          <InlineAlert
            severity="info"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => onFindPartner(course)}
                aria-label={`Find an alternating partner for ${course.courseCode}`}
              >
                Find partner
              </Button>
            }
          >
            Odd hours: this course needs a session every other week. It can share a time with
            another course that also needs one, in alternating weeks (week A and week B).
          </InlineAlert>
        )}

        {course.slots.length === 0 && (
          <InlineAlert severity="warning">
            No group {groupNumber} slots for this course. Add them to the offering first.
          </InlineAlert>
        )}
      </Stack>

      {course.slots.map((slot) => (
        <SlotRow
          key={slot._id}
          course={course}
          slot={slot}
          picks={picks}
          placed={placed}
          onPick={onPick}
          readOnly={readOnly}
        />
      ))}
    </Box>
  );
}

// Lists slots of other courses that can share a time with this course in alternating weeks; the Coordinator picks
// one pairing and applies it.
function PartnerDialog({ course, options, picks, onApply, onClose }) {
  const [choice, setChoice] = useState('');
  const [error, setError] = useState('');
  const suggestions = course ? partnerSuggestions(course, options, picks) : [];
  const hasPlaced = course
    ? course.slots.some((s) => picks[s._id] === 'A' || picks[s._id] === 'B')
    : false;

  // Closes the dialog and forgets the choice, so the next course starts clean.
  const close = () => {
    setChoice('');
    setError('');
    onClose();
  };

  // Applies the chosen pairing, or asks for one.
  const submit = () => {
    const chosen = suggestions.find((s) => s.key === choice);
    if (!chosen) {
      setError(
        suggestions.length
          ? 'Choose a pairing first.'
          : 'No pairing to use. Choose Cancel, then pick a week A or week B slot for this course on its own.',
      );
      return;
    }
    setChoice('');
    setError('');
    onApply(chosen.sets);
  };

  return (
    <FormDialog
      open={Boolean(course)}
      title={`Alternating partner for ${course?.courseCode ?? ''}`}
      onClose={close}
      onSubmit={submit}
      submitLabel="Use this pairing"
      error={error}
    >
      {suggestions.length === 0 ? (
        <InlineAlert severity="info">
          {hasPlaced
            ? "No other course has a free every-other-week slot at the same time as this course's every-other-week session."
            : 'No matching times: no other course needing an every-other-week session has a free slot at the same time. Pick a slot for this course as week A or week B on its own.'}
        </InlineAlert>
      ) : (
        <RadioGroup
          aria-label={`Pairings for ${course?.courseCode ?? ''}`}
          value={choice}
          onChange={(e) => {
            setChoice(e.target.value);
            setError('');
          }}
        >
          {suggestions.map(({ key, anchor, sets }) => {
            const first = sets[0];
            const when = `${first.slot.day} ${first.slot.startTime}-${first.slot.endTime}`;
            const text = sets.map((s) => `${s.courseCode} as Week ${s.week}`).join(' + ');
            const rooms = sets.map((s) => s.slot.room).join(' / ');
            const sharing = anchor
              ? `same time as ${anchor.courseCode} (Week ${anchor.week}), `
              : '';
            return (
              <FormControlLabel
                key={key}
                value={key}
                control={<Radio />}
                label={
                  <ListItemText primary={text} secondary={`${sharing}${when} (rooms ${rooms})`} />
                }
              />
            );
          })}
        </RadioGroup>
      )}
    </FormDialog>
  );
}

// REQ-028 / REQ-029: slot picker, weekly preview, checklist and save buttons for one template. It renders flat
// numbered step sections (SectionCard step), so it must sit inside a PageContainer.
// Mount it with a `key` per cohort so `initialPicks` is read once and never copied in an effect.
// onSave(publish, courses) returns a promise; a rejection is shown with the server's details.
// `options` must already be limited to the slots of `groupNumber` (see keepGroupSlots).
export default function ScheduleTemplateEditor({
  options,
  groupNumber,
  initialPicks,
  readOnly = false,
  canSubmit = true,
  submitHint = '',
  draftLabel = 'Save as draft',
  publishLabel = 'Publish',
  actionsNote = '',
  cancelTo,
  onSave,
}) {
  const [picks, setPicks] = useState(() => initialPicks ?? {});
  const [saveError, setSaveError] = useState(null);
  const [savingMode, setSavingMode] = useState(''); // 'draft' | 'publish' while a save runs
  const [partnerFor, setPartnerFor] = useState(null);

  const placed = useMemo(() => placedSessions(options, picks), [options, picks]);
  const remaining = useMemo(() => remainingWork(options, picks), [options, picks]);
  const clashes = useMemo(() => clashList(options, picks), [options, picks]);
  const extras = useMemo(() => overPickedSessions(options, picks), [options, picks]);

  const saving = Boolean(savingMode);
  const hasPicks = placed.length > 0;
  const draftValid = hasPicks && clashes.length === 0 && extras.length === 0;
  const canSaveDraft = canSubmit && draftValid && !saving;
  const canPublish = canSubmit && options.length > 0 && remaining.length === 0 && !saving;

  // Sets or clears how one slot is used ('' removes it).
  const pick = (slotId, mode) =>
    setPicks((current) => {
      const next = { ...current };
      if (mode) next[slotId] = mode;
      else delete next[slotId];
      return next;
    });

  // Applies only the suggested unplaced slots with their weeks; placed sessions stay untouched.
  const applyPartner = (sets) => {
    setPicks((current) => {
      const next = { ...current };
      for (const { slot, week } of sets) next[slot._id] = week;
      return next;
    });
    setPartnerFor(null);
  };

  // Sends the picks; the page decides the request, the message and navigation, errors are shown here.
  const save = async (publish) => {
    setSavingMode(publish ? 'publish' : 'draft');
    setSaveError(null);
    try {
      await onSave(publish, toRequestCourses(options, picks));
    } catch (e) {
      setSaveError({ message: getErrorMessage(e), details: e.response?.data?.details ?? [] });
      setSavingMode('');
    }
  };

  if (options.length === 0) {
    return (
      <SectionCard step={!readOnly} title="Courses and slots">
        <EmptyState
          title="No published offerings"
          description="There are no published offerings for this term, major and semester. The Administrator has to create and publish them first."
        />
      </SectionCard>
    );
  }

  const previewSessions = placed.map(({ courseCode, slot, week }) => ({
    key: slot._id,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    title: courseCode,
    subtitle: `${SLOT_TYPE_LABELS[slot.type]} - ${slot.room}`,
    week,
  }));

  let draftHint = '';
  if (!hasPicks) draftHint = 'Pick at least one slot to save.';
  else if (!draftValid) draftHint = 'Remove clashes and extra sessions to save.';

  return (
    // Stacked on every screen up to xl; on very wide screens the preview and checklist sit beside the courses.
    <Box sx={{ display: 'flex', gap: 4, flexDirection: { xs: 'column', xl: 'row' } }}>
      <Box sx={{ flex: 3, minWidth: 0 }}>
        <SectionCard step={!readOnly}
          title="Courses and slots"
          description={
            readOnly
              ? `The slots this group ${groupNumber} template uses.`
              : `Choose how each group ${groupNumber} slot is used. A course is covered when every chip is green.`
          }
        >
          {options.map((course) => (
            <CourseBlock
              key={course.offeringId}
              course={course}
              groupNumber={groupNumber}
              picks={picks}
              placed={placed}
              onPick={pick}
              onFindPartner={setPartnerFor}
              readOnly={readOnly}
            />
          ))}
        </SectionCard>
      </Box>

      <Box sx={{ flex: 2, minWidth: 0 }}>
        <Box sx={{ position: { xl: 'sticky' }, top: { xl: 80 } }}>
          <SectionCard step={!readOnly}
            title="Weekly preview"
            description="The week students in this group get, with the sessions picked so far."
          >
            <WeeklySchedule sessions={previewSessions} />
          </SectionCard>

          {!readOnly && (
            <SectionCard step={!readOnly}
              title="Before publishing"
              description="Every course must be fully covered with no clashes."
            >
              <Stack spacing={2}>
                {remaining.length === 0 ? (
                  <InlineAlert severity="success">
                    Every course is fully covered and nothing clashes. Ready to publish.
                  </InlineAlert>
                ) : (
                  <List dense disablePadding>
                    {remaining.map((note) => (
                      <ListItem key={note} disableGutters>
                        <ListItemText primary={note} />
                      </ListItem>
                    ))}
                  </List>
                )}

                {saveError && (
                  <InlineAlert severity="error" title="Could not save the template">
                    {saveError.message}
                    {saveError.details.length > 0 && (
                      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                        {saveError.details.map((d) => (
                          <li key={`${d.path}-${d.message}`}>{d.message}</li>
                        ))}
                      </Box>
                    )}
                  </InlineAlert>
                )}

                <Stack
                  direction="row" useFlexGap
                  spacing={1}
                  sx={{ justifyContent: 'flex-end', flexWrap: 'wrap', rowGap: 1 }}
                >
                  <Button component={RouterLink} to={cancelTo} disabled={saving}>
                    Cancel
                  </Button>
                  <Button
                    variant="outlined"
                    disabled={!canSaveDraft}
                    loading={savingMode === 'draft'}
                    onClick={() => save(false)}
                  >
                    {draftLabel}
                  </Button>
                  <Button
                    variant="contained"
                    disabled={!canPublish}
                    loading={savingMode === 'publish'}
                    onClick={() => save(true)}
                  >
                    {publishLabel}
                  </Button>
                </Stack>
                {[submitHint, canSubmit ? draftHint : '', actionsNote]
                  .filter(Boolean)
                  .map((text) => (
                    <Typography
                      key={text}
                      variant="caption"
                      color="text.secondary"
                      display="block"
                      align="right"
                    >
                      {text}
                    </Typography>
                  ))}
              </Stack>
            </SectionCard>
          )}
        </Box>
      </Box>

      <PartnerDialog
        course={partnerFor}
        options={options}
        picks={picks}
        onApply={applyPartner}
        onClose={() => setPartnerFor(null)}
      />
    </Box>
  );
}
