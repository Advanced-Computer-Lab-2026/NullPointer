import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
  MenuItem,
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

// One course with its required sessions and the slots the Coordinator can pick.
function CourseCard({ course, groupNumber, picks, placed, onPick, onFindPartner, readOnly }) {
  const progress = courseProgress(course, picks);
  const typesNeeded = course.plan
    ? SLOT_TYPES.filter((t) => course.plan[t].weekly + course.plan[t].alternating > 0)
    : [];

  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
      <Typography variant="subtitle1" component="h2" fontWeight={600}>
        {course.courseCode} - {course.courseName}
      </Typography>
      {course.hours && (
        <Typography variant="body2" color="text.secondary" gutterBottom>
          Weekly hours: lecture {course.hours.lecture}, tutorial {course.hours.tutorial}, lab{' '}
          {course.hours.lab}
        </Typography>
      )}

      {!course.plan && (
        <Alert severity="warning" sx={{ mb: 1 }}>
          Lecture, tutorial and lab hours are missing in the course catalogue, so this course cannot
          be checked or published yet.
        </Alert>
      )}

      {course.plan && (
        <Stack direction="row" spacing={1} sx={{ mb: 1, flexWrap: 'wrap', rowGap: 1 }}>
          {typesNeeded.map((type) => (
            <Chip
              key={type}
              size="small"
              label={requirementText(course.plan, progress, type)}
              color={isTypeDone(course.plan, progress, type) ? 'success' : 'default'}
            />
          ))}
        </Stack>
      )}

      {needsAlternating(course) && !readOnly && (
        <Alert
          severity="info"
          sx={{ mb: 1 }}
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
          Odd hours: this course needs a session every other week. It can share a time with another
          course that also needs one, in alternating weeks (week A and week B).
        </Alert>
      )}

      {course.slots.length === 0 && (
        <Alert severity="warning">No group {groupNumber} slots for this course</Alert>
      )}

      <TableContainer sx={course.slots.length === 0 ? { display: 'none' } : undefined}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Type</TableCell>
              <TableCell>Day and time</TableCell>
              <TableCell>Room</TableCell>
              <TableCell>Seats left</TableCell>
              <TableCell sx={{ minWidth: 240 }}>Use as</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {course.slots.map((slot) => {
              const mode = picks[slot._id] ?? '';
              const allowAlternating = course.plan?.[slot.type].alternating > 0;
              const modes = allowAlternating ? ['weekly', 'A', 'B'] : ['weekly'];
              const open = availableModes(course, slot, picks);
              const quotaFull = !readOnly && !mode && !modes.some((m) => open.includes(m));
              const helperId = `quota-${slot._id}`;
              const usability =
                !mode && !readOnly && !quotaFull
                  ? slotUsability(course, slot, picks, placed, modes)
                  : null;
              const clashing = usability?.clash;
              const canShare = clashing && usability.usable.length > 0;
              return (
                <TableRow key={slot._id} selected={Boolean(mode)}>
                  <TableCell>{SLOT_TYPE_LABELS[slot.type]}</TableCell>
                  <TableCell>
                    {slot.day} {slot.startTime}-{slot.endTime}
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
                  </TableCell>
                  <TableCell>{slot.room}</TableCell>
                  <TableCell>
                    {slot.remainingCapacity > 0 ? (
                      slot.remainingCapacity
                    ) : (
                      <Typography variant="body2" color="error">
                        Full
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell>
                    <TextField
                      select
                      size="small"
                      fullWidth
                      value={mode}
                      disabled={readOnly || quotaFull}
                      helperText={quotaFull ? `Enough ${slot.type} slots picked` : undefined}
                      onChange={(e) => onPick(slot._id, e.target.value)}
                      slotProps={{
                        select: { displayEmpty: true },
                        htmlInput: {
                          'aria-label': `Use ${slotLabel(course.courseCode, slot)} as`,
                          'aria-describedby': quotaFull ? helperId : undefined,
                        },
                        formHelperText: { id: helperId },
                      }}
                    >
                      <MenuItem value="">Not used</MenuItem>
                      {modes.map((m) => (
                        <MenuItem
                          key={m}
                          value={m}
                          disabled={
                            m !== mode && (!open.includes(m) || Boolean(findClash(slot, m, placed)))
                          }
                        >
                          {MODE_LABELS[m]}
                        </MenuItem>
                      ))}
                    </TextField>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
}

// Lists slots of other courses that can share a time with this course in alternating weeks.
function PartnerDialog({ course, options, picks, onApply, onClose }) {
  const suggestions = course ? partnerSuggestions(course, options, picks) : [];
  const hasPlaced = course
    ? course.slots.some((s) => picks[s._id] === 'A' || picks[s._id] === 'B')
    : false;
  return (
    <Dialog open={Boolean(course)} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Alternating partner for {course?.courseCode}</DialogTitle>
      <DialogContent>
        {suggestions.length === 0 ? (
          <Alert severity="info">
            {hasPlaced
              ? 'No other course has a free every-other-week slot at the same time as this course’s every-other-week session.'
              : 'No matching times: no other course needing an every-other-week session has a free slot at the same time. Pick a slot for this course as week A or week B on its own.'}
          </Alert>
        ) : (
          <List dense>
            {suggestions.map(({ key, partner, anchor, sets }) => {
              const first = sets[0];
              const when = `${first.slot.day} ${first.slot.startTime}-${first.slot.endTime}`;
              const text = sets.map((s) => `${s.courseCode} as Week ${s.week}`).join(' + ');
              const rooms = sets.map((s) => s.slot.room).join(' / ');
              const sharing = anchor
                ? `same time as ${anchor.courseCode} (Week ${anchor.week}), `
                : '';
              return (
                <ListItem
                  key={key}
                  secondaryAction={
                    <Button
                      size="small"
                      onClick={() => onApply(sets)}
                      aria-label={`Use ${text} with ${partner.courseCode} on ${when}`}
                    >
                      Use
                    </Button>
                  }
                >
                  <ListItemText primary={text} secondary={`${sharing}${when} (rooms ${rooms})`} />
                </ListItem>
              );
            })}
          </List>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

// REQ-028 / REQ-029: slot picker, weekly preview, checklist and save buttons for one template.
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
  cancelState,
  onSave,
}) {
  const [picks, setPicks] = useState(() => initialPicks ?? {});
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [partnerFor, setPartnerFor] = useState(null);

  const placed = useMemo(() => placedSessions(options, picks), [options, picks]);
  const remaining = useMemo(() => remainingWork(options, picks), [options, picks]);
  const clashes = useMemo(() => clashList(options, picks), [options, picks]);
  const extras = useMemo(() => overPickedSessions(options, picks), [options, picks]);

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

  // Sends the picks; the page decides the request and navigation, errors are shown here.
  const save = async (publish) => {
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(publish, toRequestCourses(options, picks));
    } catch (e) {
      setSaveError({ message: getErrorMessage(e), details: e.response?.data?.details ?? [] });
      setSaving(false);
    }
  };

  if (options.length === 0) {
    return (
      <Alert severity="info">
        There are no published offerings for this term, major and semester. The Administrator has to
        create and publish them first.
      </Alert>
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
    <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', lg: 'row' } }}>
      <Box sx={{ flex: 3, minWidth: 0 }}>
        {options.map((course) => (
          <CourseCard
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
      </Box>

      <Box sx={{ flex: 2, minWidth: 0 }}>
        <Paper sx={{ p: 2, mb: 2, position: { lg: 'sticky' }, top: { lg: 80 } }}>
          <Typography variant="subtitle1" component="h2" gutterBottom>
            Weekly preview
          </Typography>
          <WeeklySchedule sessions={previewSessions} />

          {!readOnly && (
            <>
              <Typography variant="subtitle1" component="h2" sx={{ mt: 2 }}>
                Before publishing
              </Typography>
              {remaining.length === 0 ? (
                <Alert severity="success" sx={{ mt: 1 }}>
                  Every course is fully covered and nothing clashes. Ready to publish.
                </Alert>
              ) : (
                <List dense>
                  {remaining.map((note) => (
                    <ListItem key={note} disableGutters>
                      <ListItemText primary={note} />
                    </ListItem>
                  ))}
                </List>
              )}

              {saveError && (
                <Alert severity="error" sx={{ mt: 1 }}>
                  {saveError.message}
                  {saveError.details.length > 0 && (
                    <ul style={{ margin: 0, paddingLeft: 20 }}>
                      {saveError.details.map((d) => (
                        <li key={`${d.path}-${d.message}`}>{d.message}</li>
                      ))}
                    </ul>
                  )}
                </Alert>
              )}

              <Stack
                direction="row"
                spacing={1}
                sx={{ mt: 2, justifyContent: 'flex-end', flexWrap: 'wrap', rowGap: 1 }}
              >
                <Button component={RouterLink} to={cancelTo} state={cancelState}>
                  Cancel
                </Button>
                <Button variant="outlined" disabled={!canSaveDraft} onClick={() => save(false)}>
                  {draftLabel}
                </Button>
                <Button variant="contained" disabled={!canPublish} onClick={() => save(true)}>
                  {publishLabel}
                </Button>
              </Stack>
              {[submitHint, canSubmit ? draftHint : '', actionsNote].filter(Boolean).map((text) => (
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
            </>
          )}
        </Paper>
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
