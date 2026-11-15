import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import PageHeader from '../../components/PageHeader';
import WeeklyCalendar from '../../components/WeeklyCalendar';
import EligibleCoursesPanel from '../../components/draft/EligibleCoursesPanel';
import { getDraft, saveDraft, markReady, processSchedule } from '../../api/advisingSchedules';
import { getErrorMessage } from '../../api/http';
import { SLOT_TYPE_LABELS, SLOT_TYPE_ORDER } from '../../utils/scheduleConstants';
import {
  buildDays,
  hasChanges,
  removeCourse,
  sessionsFromPicks,
  setPickWeek,
  togglePick,
} from '../../utils/draftSchedule';
import DraftCoursesPanel from '../../components/draft/DraftCoursesPanel';

const DATE_TIME = 'D MMM YYYY, HH:mm';
const STATUS_LABELS = {
  draft: 'Draft',
  ready_for_review: 'Ready for Student Review',
  processed: 'Processed',
};
const typeLabel = (type) => SLOT_TYPE_LABELS[type] ?? type;
const slotText = (s) =>
  `${typeLabel(s.type)} ${s.groupNumber} · ${s.day.slice(0, 3)} ${s.startTime}–${s.endTime} · ${s.room}`;

// One course of the term with its slots; clicking a slot adds or removes it from the draft.
function OfferingCard({ offering, picks, disabled, onToggle }) {
  const picked = new Set(picks.map((p) => p.slotId));
  const count = offering.slots.filter((s) => picked.has(s.id)).length;
  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 2.5 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', mb: 1 }}>
        <Typography sx={{ fontWeight: 700 }}>{offering.code}</Typography>
        <Typography color="textSecondary" noWrap sx={{ flex: 1, minWidth: 0 }}>
          {offering.name}
        </Typography>
        <Typography variant="body2" color="textSecondary" sx={{ whiteSpace: 'nowrap' }}>
          {offering.creditHours} cr
        </Typography>
      </Stack>
      <Stack spacing={1}>
        {SLOT_TYPE_ORDER.map((type) => {
          const slots = offering.slots.filter((s) => s.type === type);
          if (!slots.length) return null;
          return (
            <Stack key={type} direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
              {slots.map((s) => {
                const on = picked.has(s.id);
                return (
                  <Tooltip
                    key={s.id}
                    title={`${s.remainingCapacity} of ${s.maxCapacity} seats left`}
                  >
                    <Chip
                      label={slotText(s)}
                      onClick={disabled ? undefined : () => onToggle(offering.id, s.id)}
                      color={on ? 'primary' : 'default'}
                      variant={on ? 'filled' : 'outlined'}
                      aria-pressed={on}
                      disabled={disabled && !on}
                    />
                  </Tooltip>
                );
              })}
            </Stack>
          );
        })}
      </Stack>
      {count > 0 && (
        <Typography variant="caption" color="primary" sx={{ display: 'block', mt: 1 }}>
          {count} {count === 1 ? 'slot' : 'slots'} picked
        </Typography>
      )}
    </Paper>
  );
}

// REQ-080: what still blocks the saved draft, and the button that marks it ready for the student's review.
function ReadinessCard({ readiness, dirty, editable, busy, onMarkReady }) {
  const { canMarkReady, issues } = readiness;
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2.5 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Box>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
            Ready for student review
          </Typography>
          <Typography variant="body2" color="textSecondary">
            {dirty
              ? 'Save your changes first. The checks below are for the saved draft.'
              : issues.length
                ? 'Fix these before the student can see the schedule.'
                : 'The saved draft is complete. Marking it ready lets the student see it (read-only).'}
          </Typography>
        </Box>
        <Button
          variant="contained"
          color="success"
          onClick={onMarkReady}
          disabled={!editable || dirty || !canMarkReady || busy}
          startIcon={
            busy ? <CircularProgress size={18} color="inherit" /> : <FactCheckOutlinedIcon />
          }
          sx={{ flexShrink: 0 }}
        >
          Mark ready for review
        </Button>
      </Stack>
      {issues.length > 0 && (
        <Stack component="ul" spacing={0.5} sx={{ mt: 1.5, mb: 0, pl: 2.5 }}>
          {issues.map((issue) => (
            <Typography component="li" variant="body2" key={issue.message}>
              {issue.message}
            </Typography>
          ))}
        </Stack>
      )}
    </Paper>
  );
}

// REQ-081: process (finalize) a schedule the student has been able to review.
function ProcessCard({ readiness, busy, onProcess }) {
  const { canProcess, issues } = readiness;
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2.5 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Box>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
            Process schedule
          </Typography>
          <Typography variant="body2" color="textSecondary">
            {issues.length
              ? 'Fix these before the schedule can be processed.'
              : 'Processing makes the schedule final. The student can then download and print it.'}
          </Typography>
        </Box>
        <Button
          variant="contained"
          onClick={onProcess}
          disabled={!canProcess || busy}
          startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <TaskAltIcon />}
          sx={{ flexShrink: 0 }}
        >
          Process schedule
        </Button>
      </Stack>
      {issues.length > 0 && (
        <Stack component="ul" spacing={0.5} sx={{ mt: 1.5, mb: 0, pl: 2.5 }}>
          {issues.map((issue) => (
            <Typography component="li" variant="body2" key={issue.message}>
              {issue.message}
            </Typography>
          ))}
        </Stack>
      )}
    </Paper>
  );
}

// REQ-074: an Advisor or Coordinator opens a saved draft, keeps editing it and saves it again,
// even while it is still incomplete. Seats are not taken yet (REQ-076).
// REQ-080: when the saved draft is complete and valid, it can be marked ready for the student's review.
// REQ-081: after the review, the schedule is processed and becomes final.
export default function DraftEditorPage() {
  const { studentId } = useParams();
  const [load, setLoad] = useState({ loading: true, data: null, error: '' });
  const [picks, setPicks] = useState([]);
  const [filter, setFilter] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null); // { severity, text }
  const [confirmOpen, setConfirmOpen] = useState(null); // 'ready' | 'process' | null
  const [marking, setMarking] = useState(false);

  useEffect(() => {
    let active = true;
    getDraft(studentId)
      .then((data) => {
        if (!active) return;
        setLoad({ loading: false, data, error: '' });
        setPicks(data.schedule.entries);
      })
      .catch(
        (err) => active && setLoad({ loading: false, data: null, error: getErrorMessage(err) }),
      );
    return () => {
      active = false;
    };
  }, [studentId]);

  const { loading, data, error } = load;
  const offerings = useMemo(() => data?.offerings ?? [], [data]);
  const sessions = useMemo(() => sessionsFromPicks(offerings, picks), [offerings, picks]);
  const days = useMemo(() => buildDays(sessions), [sessions]);
  const dirty = data ? hasChanges(data.schedule.entries, picks) : false;

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (loading) {
    return (
      <Box sx={{ py: 8, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }
  if (error) {
    return (
      <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
        <Alert severity="warning">{error}</Alert>
        <Button component={RouterLink} to="/advising-schedules" startIcon={<ArrowBackIcon />}>
          Back to advising schedules
        </Button>
      </Stack>
    );
  }

  const { student, term, schedule } = data;
  const editable = schedule.isEditable;
  const credits = new Map(sessions.map((s) => [s.offeringId, s.creditHours]));
  const totalCredits = [...credits.values()].reduce((sum, c) => sum + c, 0);
  const clashes = days.some((d) => d.sessions.some((s) => s.hasClash));
  const query = filter.trim().toLowerCase();
  const shown = offerings.filter(
    (o) => !query || `${o.code} ${o.name}`.toLowerCase().includes(query),
  );

  // REQ-072: removing a course changed the saved draft (its slots and its version): the editor shows it as it is now.
  // The remove button only works on a saved draft, so no unsaved pick is lost.
  function handleCourseRemoved(draft) {
    setLoad({ loading: false, data: draft, error: '' });
    setPicks(draft.schedule.entries);
  }

  async function handleSave() {
    setSaving(true);
    setMessage(null);
    try {
      const saved = await saveDraft(studentId, {
        termId: term.id,
        entries: picks,
        version: schedule.version,
      });
      setLoad({ loading: false, data: saved, error: '' });
      setPicks(saved.schedule.entries);
      setMessage({ severity: 'success', text: 'Draft saved. You can continue editing it later.' });
    } catch (err) {
      setMessage({ severity: 'error', text: getErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  // REQ-080 (mark ready) and REQ-081 (process): both move the saved schedule one status forward.
  const STEPS = {
    ready: {
      call: markReady,
      done: 'Marked ready for review. The student can now see this schedule.',
      title: 'Mark ready for student review?',
      text: `${student.fullName} will be able to see this schedule (read-only), and it can no longer be edited here.`,
      button: 'Mark ready',
      color: 'success',
    },
    process: {
      call: processSchedule,
      done: 'Schedule processed. It is final, and the student can download and print it.',
      title: 'Process this schedule?',
      text: `The schedule becomes final for ${student.fullName}. It can only be changed again by reopening it.`,
      button: 'Process',
      color: 'primary',
    },
  };
  const step = confirmOpen ? STEPS[confirmOpen] : null;

  async function handleConfirm() {
    const { call, done } = STEPS[confirmOpen];
    setConfirmOpen(null);
    setMarking(true);
    setMessage(null);
    try {
      const saved = await call(studentId, { termId: term.id, version: schedule.version });
      setLoad({ loading: false, data: saved, error: '' });
      setPicks(saved.schedule.entries);
      setMessage({ severity: 'success', text: done });
    } catch (err) {
      setMessage({ severity: 'error', text: getErrorMessage(err) });
    } finally {
      setMarking(false);
    }
  }

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Edit draft schedule"
        description={`${student.fullName} · ${student.studentId} · ${term.season} ${term.academicYear}`}
        actions={
          <Stack direction="row" spacing={1}>
            <Button component={RouterLink} to="/advising-schedules" startIcon={<ArrowBackIcon />}>
              Back
            </Button>
            <Button
              variant="contained"
              onClick={handleSave}
              disabled={!editable || !dirty || saving}
              startIcon={
                saving ? <CircularProgress size={18} color="inherit" /> : <SaveOutlinedIcon />
              }
            >
              Save draft
            </Button>
          </Stack>
        }
      />

      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <Chip label={STATUS_LABELS[schedule.status] ?? schedule.status} color="primary" />
        {dirty ? (
          <Chip label="Unsaved changes" color="warning" variant="outlined" />
        ) : (
          <Typography variant="body2" color="textSecondary">
            Saved {dayjs(schedule.updatedAt).format(DATE_TIME)}
          </Typography>
        )}
        <Typography variant="body2" color="textSecondary" sx={{ ml: { sm: 'auto' } }}>
          {credits.size} {credits.size === 1 ? 'course' : 'courses'} · {totalCredits} credit hours ·{' '}
          {sessions.length} {sessions.length === 1 ? 'slot' : 'slots'}
        </Typography>
      </Stack>

      {!editable && (
        <Alert severity="info" variant="outlined">
          {schedule.status === 'draft'
            ? 'The advising deadline has passed, so this draft can no longer be edited.'
            : schedule.status === 'ready_for_review'
              ? "This schedule is ready for the student's review, so it can no longer be edited here."
              : schedule.status === 'processed'
                ? `This schedule is processed (final)${schedule.processedAt ? ` since ${dayjs(schedule.processedAt).format(DATE_TIME)}` : ''}.`
                : 'Only a draft can be edited. Reopen the schedule first.'}
        </Alert>
      )}
      {message && (
        <Alert severity={message.severity} onClose={() => setMessage(null)}>
          {message.text}
        </Alert>
      )}
      {schedule.status === 'draft' && (
        <ReadinessCard
          readiness={data.readiness ?? { canMarkReady: false, issues: [] }}
          dirty={dirty}
          editable={editable}
          busy={marking}
          onMarkReady={() => setConfirmOpen('ready')}
        />
      )}
      {schedule.status === 'ready_for_review' && (
        <ProcessCard
          readiness={data.readiness ?? { canProcess: false, issues: [] }}
          busy={marking}
          onProcess={() => setConfirmOpen('process')}
        />
      )}
      <Dialog open={Boolean(step)} onClose={() => setConfirmOpen(null)}>
        {step && (
          <>
            <DialogTitle>{step.title}</DialogTitle>
            <DialogContent>
              <DialogContentText>{step.text}</DialogContentText>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setConfirmOpen(null)}>Cancel</Button>
              <Button variant="contained" color={step.color} onClick={handleConfirm}>
                {step.button}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
      {clashes && (
        <Alert severity="warning" variant="outlined">
          Some picked slots clash. You can still save the draft, but it cannot be processed like
          this.
        </Alert>
      )}
      <DraftCoursesPanel
        studentId={studentId}
        termId={term.id}
        editable={editable}
        dirty={dirty}
        entries={picks}
        offerings={offerings}
        draftVersion={schedule.version}
        onDraftChanged={handleCourseRemoved}
      />

      <Box
        sx={{
          display: 'grid',
          gap: 3,
          gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 7fr) minmax(0, 5fr)' },
          alignItems: 'start',
        }}
      >
        <Stack spacing={1.5}>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
            Courses this term
          </Typography>
          <TextField
            size="small"
            placeholder="Search by code or name"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon color="action" />
                  </InputAdornment>
                ),
              },
            }}
          />
          {shown.length === 0 && (
            <Typography color="textSecondary">
              {offerings.length
                ? 'No course matches your search.'
                : 'No published courses in this term.'}
            </Typography>
          )}
          {shown.map((o) => (
            <OfferingCard
              key={o.id}
              offering={o}
              picks={picks}
              disabled={!editable}
              onToggle={(offeringId, slotId) => setPicks((p) => togglePick(p, offeringId, slotId))}
            />
          ))}
        </Stack>

        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2.5 }}>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 1 }}>
            Picked slots
          </Typography>
          {sessions.length === 0 ? (
            <Typography color="textSecondary">
              Nothing picked yet. Click a slot on the left to add it.
            </Typography>
          ) : (
            <Stack spacing={1}>
              {[...credits.keys()].map((offeringId) => {
                const own = sessions.filter((s) => s.offeringId === offeringId);
                return (
                  <Box key={offeringId} sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}>
                    <Stack direction="row" sx={{ alignItems: 'center' }}>
                      <Typography sx={{ fontWeight: 700, flex: 1 }}>
                        {own[0].courseCode}{' '}
                        <Typography component="span" variant="body2" color="textSecondary">
                          {own[0].creditHours} cr
                        </Typography>
                      </Typography>
                      {editable && (
                        <Button
                          size="small"
                          onClick={() => setPicks((p) => removeCourse(p, offeringId))}
                        >
                          Remove course
                        </Button>
                      )}
                    </Stack>
                    {own.map((s) => (
                      <Stack
                        key={s.slotId}
                        direction="row"
                        spacing={1}
                        sx={{ alignItems: 'center', py: 0.5 }}
                      >
                        <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
                          {slotText(s)}
                        </Typography>
                        <TextField
                          select
                          size="small"
                          value={s.week ?? ''}
                          onChange={(e) =>
                            setPicks((p) => setPickWeek(p, s.slotId, e.target.value))
                          }
                          disabled={!editable}
                          sx={{ width: 130 }}
                          slotProps={{
                            htmlInput: {
                              'aria-label': `${s.courseCode} ${typeLabel(s.type)} week`,
                            },
                          }}
                        >
                          <MenuItem value="">Every week</MenuItem>
                          <MenuItem value="A">Week A</MenuItem>
                          <MenuItem value="B">Week B</MenuItem>
                        </TextField>
                        {editable && (
                          <IconButton
                            size="small"
                            aria-label={`Remove ${s.courseCode} ${typeLabel(s.type)} ${s.groupNumber}`}
                            onClick={() => setPicks((p) => togglePick(p, s.offeringId, s.slotId))}
                          >
                            <CloseIcon fontSize="small" />
                          </IconButton>
                        )}
                      </Stack>
                    ))}
                  </Box>
                );
              })}
            </Stack>
          )}
        </Paper>
      </Box>

      <Box component="section">
        <EligibleCoursesPanel studentId={student.studentId} termId={term.id} />
      </Box>

      <Box component="section">
        <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 1.5 }}>
          Week preview
        </Typography>
        <WeeklyCalendar days={days} />
      </Box>
    </Stack>
  );
}
