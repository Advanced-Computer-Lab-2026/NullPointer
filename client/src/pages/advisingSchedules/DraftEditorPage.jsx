import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  Box,
  Button,
  Chip,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import CloseIcon from '@mui/icons-material/Close';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import RefreshIcon from '@mui/icons-material/Refresh';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import WeeklyCalendar from '../../components/WeeklyCalendar';
import {
  getDraft,
  saveDraft,
  markReady,
  processSchedule,
  getValidation,
  reopenSchedule,
} from '../../api/advisingSchedules';
import { getErrorMessage } from '../../api/http';
import { SLOT_TYPE_LABELS } from '../../utils/scheduleConstants';
import {
  buildDays,
  hasChanges,
  sessionsFromPicks,
  setPickWeek,
  togglePick,
} from '../../utils/draftSchedule';
import DraftCoursesPanel from '../../components/draft/DraftCoursesPanel';
import {
  ConfirmDialog,
  ErrorState,
  FormDialog,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
  WorkflowStepper,
} from '../../ui';
import SlotPickerDialog from './SlotPickerDialog';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import useScheduleAgent from '../../components/scheduleAgent/useScheduleAgent';
import AgentHeaderActions from '../../components/scheduleAgent/AgentHeaderActions';
import ScheduleAgentPanel from '../../components/scheduleAgent/ScheduleAgentPanel';
import { useAgentPanelWidth } from '../../components/scheduleAgent/panelWidth';
import CalendarViewWeekOutlinedIcon from '@mui/icons-material/CalendarViewWeekOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined';

const DATE_TIME = 'D MMM YYYY, HH:mm';
const AUTO_SAVE_MS = 2000; // wait this long after the last change, then save by itself
const STATUS_LABELS = {
  draft: 'Draft',
  ready_for_review: 'Ready for Student Review',
  processed: 'Processed',
};
// Wovn: course codes, times and IDs in the mono face
const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono, fontWeight: 600 });
// Where the schedule is in its flow (processed = every step done)
const FLOW = ['Draft', 'Ready for student review', 'Processed'];
const FLOW_STEP = { draft: 0, ready_for_review: 1, processed: FLOW.length };
const typeLabel = (type) => SLOT_TYPE_LABELS[type] ?? type;
const slotText = (s) =>
  `${typeLabel(s.type)} ${s.groupNumber} · ${s.day.slice(0, 3)} ${s.startTime}–${s.endTime} · ${s.room}`;

// REQ-079: the validation issues grouped the way the requirement lists them.
const ISSUE_GROUPS = [
  ['Missing mandatory courses', ['MANDATORY_LEFT_OUT', 'MANDATORY_NO_SLOTS']],
  ['Missing required slots', ['EMPTY', 'MISSING_SLOT', 'TOO_MANY_SLOTS', 'ADDED_NO_SLOTS']],
  ['Prerequisites', ['PREREQUISITE']],
  // REQ-070 rules checked again for every course of the draft
  ['Courses the student cannot take', ['ALREADY_PASSED', 'NOT_IN_SEASON', 'BACHELOR_TERM']],
  ['Unpublished offerings', ['UNPUBLISHED', 'ADDED_NOT_OFFERED']],
  ['Timetable clashes', ['CLASH']],
  ['Capacity', ['CAPACITY']],
  ['Credit hours', ['CREDIT_HOURS_OVER', 'EXTRA_HOURS_PENDING', 'EXTRA_HOURS_PAYMENT']],
];
const codeKey = (code) =>
  String(code ?? '')
    .trim()
    .toLowerCase();
function groupIssues(issues) {
  const known = new Set(ISSUE_GROUPS.flatMap(([, codes]) => codes));
  const groups = ISSUE_GROUPS.map(([title, codes]) => ({
    title,
    issues: issues.filter((i) => codes.includes(i.code)),
  }));
  groups.push({ title: 'Other', issues: issues.filter((i) => !known.has(i.code)) });
  return groups.filter((g) => g.issues.length);
}

// REQ-079: every validation issue of the saved schedule, checked again on demand.
// REQ-080 (mark ready) and REQ-081 (process) are allowed only when nothing is left.
function ValidationCard({ status, readiness, dirty, editable, busy, checking, onCheck, onAction }) {
  const { issues = [], notes = [], checkedAt } = readiness;
  const isDraft = status === 'draft';
  const can = isDraft ? readiness.canMarkReady : readiness.canProcess;
  const description = dirty
    ? 'Save your changes first. The checks below are for the saved draft.'
    : isDraft && !editable
      ? 'The advising deadline has passed, so this draft can no longer be marked ready.'
      : issues.length
        ? `${issues.length} ${issues.length === 1 ? 'issue' : 'issues'} to fix before the schedule can ${isDraft ? 'be marked ready' : 'be processed'}.`
        : isDraft
          ? 'No issues. Marking it ready lets the student see it (read-only).'
          : 'No issues. Processing makes the schedule final. The student can then download and print it.';
  return (
    <SectionCard icon={ReportProblemOutlinedIcon}
      title="Validation issues"
      description={description}
      actions={
        <>
          <Button onClick={onCheck} loading={checking} disabled={dirty} startIcon={<RefreshIcon />}>
            Check again
          </Button>
          <Button
            variant="contained"
            color={isDraft ? 'success' : 'primary'}
            onClick={onAction}
            disabled={(isDraft && !editable) || dirty || !can}
            loading={busy}
            startIcon={isDraft ? <FactCheckOutlinedIcon /> : <TaskAltIcon />}
          >
            {isDraft ? 'Mark ready for review' : 'Process schedule'}
          </Button>
        </>
      }
    >
      {issues.length === 0 ? (
        <Typography color="textSecondary">Every check passed.</Typography>
      ) : (
        <Stack spacing={1.5}>
          {groupIssues(issues).map((group) => (
            <Box key={group.title}>
              <Typography variant="subtitle2">
                {group.title} ({group.issues.length})
              </Typography>
              <Stack component="ul" spacing={0.25} sx={{ my: 0.5, pl: 2.5 }}>
                {group.issues.map((issue) => (
                  <Typography component="li" variant="body2" key={issue.message}>
                    {issue.message}
                  </Typography>
                ))}
              </Stack>
            </Box>
          ))}
        </Stack>
      )}
      {/* REQ-079: worth knowing, but they do not block the schedule */}
      {notes.length > 0 && (
        <Box sx={{ mt: 1.5 }}>
          <InlineAlert severity="info" title="Not required this term">
            {notes.map((note) => note.message).join('. ')}.
          </InlineAlert>
        </Box>
      )}
      {checkedAt && (
        <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mt: 1 }}>
          Checked {dayjs(checkedAt).format(DATE_TIME)}
        </Typography>
      )}
    </SectionCard>
  );
}

// REQ-074: an Advisor or Coordinator opens a saved draft, keeps editing it and saves it again, even incomplete.
// REQ-075/076/077/078: view a course's slots with the seats left, then assign, change and remove slots.
// Every change is saved by itself a moment later (auto-save); "Save draft" saves at once. A save takes or gives back
// the seats; overlapping slots are never saved.
// REQ-079: every validation issue. REQ-080: mark ready for review. REQ-081: process. REQ-082: reopen with a reason.
export default function DraftEditorPage() {
  const { studentId } = useParams();
  const notify = useNotify();
  const [load, setLoad] = useState({ loading: true, data: null, error: '' });
  const [picks, setPicks] = useState([]);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(null); // 'ready' | 'process' | null
  // REQ-078: slots waiting for a confirmed removal: { slotIds, title, text }. Saving gives their seats back.
  const [removing, setRemoving] = useState(null);
  const [moving, setMoving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [picker, setPicker] = useState(null); // { offeringId, replacing: { slotId, type } | null }
  const [reopen, setReopen] = useState({ open: false, reason: '', error: '', busy: false });

  const [failedPicks, setFailedPicks] = useState(null); // the picks an auto-save could not save
  const savingRef = useRef(false);

  const show = useCallback((data) => {
    setLoad({ loading: false, data, error: '' });
    setPicks(data.schedule.entries);
  }, []);

  const fetchDraft = useCallback(
    (isActive = () => true) =>
      getDraft(studentId)
        .then((data) => isActive() && show(data))
        .catch(
          (err) =>
            isActive() && setLoad({ loading: false, data: null, error: getErrorMessage(err) }),
        ),
    [studentId, show],
  );

  useEffect(() => {
    let active = true;
    fetchDraft(() => active);
    return () => {
      active = false;
    };
  }, [fetchDraft]);

  // Schedule agent (extra feature, Advisor only). After it saves a change, the draft and the courses panel reload.
  const { user } = useAuth() ?? {};
  const [agentRevision, setAgentRevision] = useState(0);
  const agent = useScheduleAgent(studentId, {
    onDraftChanged: () => {
      setAgentRevision((n) => n + 1);
      fetchDraft();
    },
  });
  // The agent window and the page share the screen from sm up: the page gets a right margin of the window's width,
  // follows it live while the advisor drags the edge, and gets it back when the window closes. Below sm the window
  // covers the page (full screen), as before.
  const theme = useTheme();
  const docked = useMediaQuery(theme.breakpoints.up('sm'));
  const {
    width: agentWidth,
    setWidth: setAgentWidth,
    resizing: agentResizing,
    setResizing: setAgentResizing,
    pageRef,
  } = useAgentPanelWidth();

  const { loading, data, error } = load;
  const offerings = useMemo(() => data?.offerings ?? [], [data]);
  const sessions = useMemo(() => sessionsFromPicks(offerings, picks), [offerings, picks]);
  const days = useMemo(() => buildDays(sessions), [sessions]);
  const dirty = data ? hasChanges(data.schedule.entries, picks) : false;
  const hasClash = useMemo(() => days.some((d) => d.sessions.some((s) => s.hasClash)), [days]);
  const editable = Boolean(data?.schedule.isEditable);
  const termId = data?.term.id;
  const version = data?.schedule.version;

  // Saves the picks as they are now. Changes made while the save runs are kept and saved next.
  const persist = useCallback(
    async (sent, { quiet }) => {
      savingRef.current = true;
      setSaving(true);
      try {
        const saved = await saveDraft(studentId, { termId, entries: sent, version });
        setLoad({ loading: false, data: saved, error: '' });
        setPicks((now) => (now === sent ? saved.schedule.entries : now));
        setFailedPicks(null);
        if (!quiet) {
          notify.success(
            'Draft saved. The seats of the assigned slots are now held for the student.',
          );
        }
      } catch (err) {
        setFailedPicks(sent);
        notify.error(
          quiet ? `Could not save automatically. ${getErrorMessage(err)}` : getErrorMessage(err),
        );
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [studentId, termId, version, notify],
  );

  // Auto-save: a moment after the last change, unless slots overlap or this exact change already failed.
  useEffect(() => {
    if (!editable || !dirty || hasClash || saving || picks === failedPicks) return undefined;
    const timer = setTimeout(() => {
      if (!savingRef.current) persist(picks, { quiet: true });
    }, AUTO_SAVE_MS);
    return () => clearTimeout(timer);
  }, [editable, dirty, hasClash, saving, picks, failedPicks, persist]);

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (loading) {
    return (
      <PageContainer maxWidth="xl">
        <LoadingState
          header={{ meta: 1, actions: 1, stepper: true }}
          sections={[{ kind: 'stats', count: 4, title: true }, 'table']}
        />
      </PageContainer>
    );
  }
  if (error) {
    return (
      <PageContainer>
        <ErrorState title="Could not open the draft" message={error} onRetry={() => fetchDraft()} />
      </PageContainer>
    );
  }

  const { student, term, schedule } = data;
  // the agent works on the term open for advising, so it is offered only while that term is open (Advisor only)
  const showAgent = user?.role === ROLES.ADVISOR && data.isOpen;
  const credits = new Map(sessions.map((s) => [s.offeringId, s.creditHours]));
  const totalCredits = [...credits.values()].reduce((sum, c) => sum + c, 0);
  const clashes = days.flatMap((d) => d.sessions.filter((s) => s.hasClash));

  const handleSave = () => persist(picks, { quiet: false });

  // REQ-072: removing a course changed the saved draft (its slots and its version): the editor shows it as it is now.
  // The remove button only works on a saved draft, so no unsaved pick is lost.
  function handleCourseRemoved(draft) {
    setLoad({ loading: false, data: draft, error: '' });
    setPicks(draft.schedule.entries);
  }

  // REQ-063: a mandatory course left the draft, so its picked slots go too (their seats are given back on save)
  function handleSlotsRemoved(courseCode) {
    const ids = new Set(
      offerings.filter((o) => codeKey(o.code) === codeKey(courseCode)).map((o) => o.id),
    );
    setPicks((p) => p.filter((x) => !ids.has(x.offeringId)));
  }

  async function handleCheck() {
    setChecking(true);
    try {
      const readiness = await getValidation(studentId);
      setLoad((prev) => ({ ...prev, data: { ...prev.data, readiness } }));
      notify.info(
        readiness.issues.length
          ? `${readiness.issues.length} validation ${readiness.issues.length === 1 ? 'issue' : 'issues'} found.`
          : 'No validation issues.',
      );
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setChecking(false);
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
      tone: 'success',
    },
    process: {
      call: processSchedule,
      done: 'Schedule processed. It is final, and the student can download and print it.',
      title: 'Process this schedule?',
      text: `The schedule becomes final for ${student.fullName}. It can only be changed again by reopening it.`,
      button: 'Process',
      tone: 'primary',
    },
  };
  const step = confirm ? STEPS[confirm] : null;

  async function handleConfirm() {
    const { call, done } = STEPS[confirm];
    setMoving(true);
    try {
      show(await call(studentId, { termId: term.id, version: schedule.version }));
      notify.success(done);
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setMoving(false);
      setConfirm(null);
    }
  }

  // REQ-082: reopen a processed schedule; a reason of at least 5 characters is required.
  async function handleReopen() {
    const reason = reopen.reason.trim();
    if (reason.length < 5) {
      setReopen((r) => ({ ...r, error: 'Give a reason of at least 5 characters.' }));
      return;
    }
    setReopen((r) => ({ ...r, busy: true, error: '' }));
    try {
      show(await reopenSchedule(studentId, { termId: term.id, version: schedule.version, reason }));
      setReopen({ open: false, reason: '', error: '', busy: false });
      notify.success('Schedule reopened. It is a draft again and hidden from the student.');
    } catch (err) {
      setReopen((r) => ({ ...r, busy: false, error: getErrorMessage(err) }));
    }
  }

  // REQ-077: the new slot keeps the week of the slot it replaces, so an every-other-week session stays in week A or B
  const replaceSlot = (oldSlotId, offeringId, newSlotId) => {
    setPicks((p) => {
      const week = p.find((x) => x.slotId === oldSlotId)?.week ?? null;
      return [...p.filter((x) => x.slotId !== oldSlotId), { offeringId, slotId: newSlotId, week }];
    });
    setPicker(null);
  };

  // REQ-078: removing a slot gives its seat back at the next save (a moment later, with auto-save), and another student
  // may then take it, so the advisor confirms first.
  const confirmRemoval = () => {
    const ids = new Set(removing.slotIds);
    setPicks((p) => p.filter((x) => !ids.has(x.slotId)));
    setRemoving(null);
  };

  // The page's right margin while the agent window is docked (0 when it is closed, or below sm where it covers the page).
  const agentRoom = showAgent && agent.open && docked ? agentWidth : 0;
  const pageShift = {
    marginRight: `${agentRoom}px`,
    // a smooth margin when the window opens or closes (the same timing as the window), none while the edge is dragged
    transition: agentResizing
      ? 'none'
      : theme.transitions.create('margin-right', {
          easing: agent.open ? theme.transitions.easing.easeOut : theme.transitions.easing.sharp,
          duration: agent.open
            ? theme.transitions.duration.enteringScreen
            : theme.transitions.duration.leavingScreen,
        }),
  };

  return (
    <Box ref={pageRef} data-agent-page sx={pageShift}>
      <PageContainer maxWidth="xl">
        <PageHeader
          title={schedule.status === 'draft' ? 'Edit draft schedule' : 'Advising schedule'}
          description={`${student.fullName} · ${student.studentId} · ${term.season} ${term.academicYear}`}
          meta={
            <StatusChip
              status={schedule.reopened ? 'reopened' : schedule.status}
              label={
                schedule.reopened
                  ? 'Reopened draft'
                  : (STATUS_LABELS[schedule.status] ?? schedule.status)
              }
            />
          }
          actions={
            <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
              {showAgent && <AgentHeaderActions agent={agent} editable={editable} dirty={dirty} />}
              <Button
                variant="contained"
                onClick={handleSave}
                disabled={!editable || !dirty || clashes.length > 0}
                loading={saving}
                startIcon={<SaveOutlinedIcon />}
              >
                Save draft
              </Button>
            </Stack>
          }
        />
        {showAgent && (
          <ScheduleAgentPanel
            agent={agent}
            canBuild={editable && !dirty}
            dirty={dirty}
            width={agentWidth}
            onWidthChange={setAgentWidth}
            onResizingChange={setAgentResizing}
          />
        )}
  
        <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
          {saving ? (
            <Typography variant="body2" color="textSecondary" role="status">
              Saving…
            </Typography>
          ) : dirty ? (
            <Chip
              label={
                clashes.length
                  ? 'Not saved: fix the overlapping slots'
                  : picks === failedPicks
                    ? 'Not saved: check the message and try again'
                    : 'Unsaved changes'
              }
              color="warning"
              variant="outlined"
            />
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
  
        <WorkflowStepper steps={FLOW} activeStep={FLOW_STEP[schedule.status] ?? 0} />
  
        {schedule.reopened && (
          <InlineAlert severity="warning" title="Reopened schedule">
            Reopened {dayjs(schedule.reopened.at).format(DATE_TIME)}. Reason:{' '}
            {schedule.reopened.reason}. The student cannot see it until it is marked ready for review
            again.
          </InlineAlert>
        )}
        {!editable && (
          <InlineAlert severity="info">
            {schedule.status === 'draft'
              ? schedule.reopened
                ? 'After the advising deadline, only the Coordinator can edit a reopened schedule.'
                : 'The advising deadline has passed, so this draft can no longer be edited.'
              : schedule.status === 'ready_for_review'
                ? "This schedule is ready for the student's review, so it can no longer be edited here."
                : schedule.status === 'processed'
                  ? `This schedule is processed (final)${schedule.processedAt ? ` since ${dayjs(schedule.processedAt).format(DATE_TIME)}` : ''}.`
                  : 'Only a draft can be edited. Reopen the schedule first.'}
          </InlineAlert>
        )}
        {clashes.length > 0 && (
          <InlineAlert severity="error" title="Overlapping slots">
            {clashes
              .map(
                (s) => `${s.courseCode} ${typeLabel(s.type).toLowerCase()} (${s.day} ${s.startTime})`,
              )
              .join(', ')}{' '}
            overlap. Change or remove one of them before saving.
          </InlineAlert>
        )}
  
        {/* 01: REQ-063/064 mandatory courses, REQ-070/071/072 eligible and added courses, REQ-073 hours */}
        <DraftCoursesPanel
          key={agentRevision}
          studentId={studentId}
          termId={term.id}
          editable={editable}
          dirty={dirty}
          entries={picks}
          offerings={offerings}
          draftVersion={schedule.version}
          onDraftChanged={handleCourseRemoved}
          onSlotsRemoved={handleSlotsRemoved}
          onPickSlots={(offeringId) => setPicker({ offeringId, replacing: null })}
        />
  
        <ConfirmDialog
          open={Boolean(removing)}
          title={removing?.title}
          description={removing?.text}
          confirmLabel="Remove"
          tone="error"
          onConfirm={confirmRemoval}
          onClose={() => setRemoving(null)}
        />
        <ConfirmDialog
          open={Boolean(step)}
          title={step?.title}
          description={step?.text}
          confirmLabel={step?.button}
          tone={step?.tone}
          loading={moving}
          onConfirm={handleConfirm}
          onClose={() => setConfirm(null)}
        />
        <FormDialog
          open={reopen.open}
          title="Reopen this schedule?"
          submitLabel="Reopen"
          loading={reopen.busy}
          error={reopen.error}
          onSubmit={handleReopen}
          onClose={() => setReopen({ open: false, reason: '', error: '', busy: false })}
        >
          <Typography variant="body2" color="textSecondary">
            {student.fullName}&apos;s schedule goes back to Draft and is hidden from the student. Its
            slots and seats are kept.
          </Typography>
          <TextField
            label="Reason for reopening"
            value={reopen.reason}
            onChange={(e) => setReopen((r) => ({ ...r, reason: e.target.value, error: '' }))}
            required
            multiline
            minRows={3}
            slotProps={{ htmlInput: { maxLength: 500 } }}
            helperText={`${reopen.reason.trim().length}/500, at least 5 characters`}
            autoFocus
          />
        </FormDialog>
        {picker && (
          <SlotPickerDialog
            key={`${picker.offeringId}:${picker.replacing?.slotId ?? ''}`}
            open
            studentId={studentId}
            offeringId={picker.offeringId}
            replacing={picker.replacing}
            picks={picks}
            sessions={sessions}
            editable={editable}
            onClose={() => setPicker(null)}
            onAssign={(offeringId, slotId) => setPicks((p) => togglePick(p, offeringId, slotId))}
            onRemove={(slotId) => setPicks((p) => p.filter((x) => x.slotId !== slotId))}
            onReplace={replaceSlot}
          />
        )}
  
        {/* 02: REQ-076/077/078 the assigned slots, next to the week they make */}
        <Box
          sx={{
            display: 'grid',
            gap: 3,
            gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 5fr) minmax(0, 7fr)' },
            alignItems: 'start',
          }}
        >
          <SectionCard icon={EventNoteOutlinedIcon}
            title="Assigned slots"
            description="Change a slot, set an every-other-week slot to week A or B, or remove it."
          >
            {sessions.length === 0 ? (
              <Typography color="textSecondary">
                Nothing assigned yet. Use Pick slots next to a course above.
              </Typography>
            ) : (
              <Stack spacing={1}>
                {[...credits.keys()].map((offeringId) => {
                  const own = sessions.filter((s) => s.offeringId === offeringId);
                  return (
                    <Box key={offeringId} sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}>
                      <Stack direction="row" sx={{ alignItems: 'center' }}>
                        <Typography sx={(t) => ({ ...mono(t), flex: 1 })}>
                          {own[0].courseCode}{' '}
                          <Typography component="span" variant="body2" color="textSecondary">
                            {own[0].creditHours} cr
                          </Typography>
                        </Typography>
                        {editable && (
                          <Button
                            size="small"
                            onClick={() =>
                              setRemoving({
                                slotIds: own.map((s) => s.slotId),
                                title: `Remove the slots of ${own[0].courseCode}?`,
                                text: `All ${own.length} ${own.length === 1 ? 'slot' : 'slots'} of ${own[0].courseCode} leave the draft and their seats are given back when it is saved, so another student can take them. The course stays in the draft without slots.`,
                              })
                            }
                          >
                            Remove its slots
                          </Button>
                        )}
                      </Stack>
                      {own.map((s) => (
                        <Box key={s.slotId} sx={{ py: 0.75 }}>
                          <Typography variant="body2">{slotText(s)}</Typography>
                          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.5 }}>
                            <TextField
                              select
                              size="small"
                              value={s.week ?? ''}
                              onChange={(e) =>
                                setPicks((p) => setPickWeek(p, s.slotId, e.target.value))
                              }
                              disabled={!editable}
                              sx={{ width: 140 }}
                              slotProps={{
                                select: { displayEmpty: true },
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
                              <>
                                <Button
                                  size="small"
                                  onClick={() =>
                                    setPicker({
                                      offeringId: s.offeringId,
                                      replacing: { slotId: s.slotId, type: s.type },
                                    })
                                  }
                                >
                                  Change
                                </Button>
                                <IconButton
                                  size="small"
                                  aria-label={`Remove ${s.courseCode} ${typeLabel(s.type)} ${s.groupNumber}`}
                                  onClick={() =>
                                    setRemoving({
                                      slotIds: [s.slotId],
                                      title: `Remove ${s.courseCode} ${typeLabel(s.type).toLowerCase()} ${s.groupNumber}?`,
                                      text: `The slot leaves the draft and its seat is given back when it is saved, so another student can take it.`,
                                    })
                                  }
                                >
                                  <CloseIcon fontSize="small" />
                                </IconButton>
                              </>
                            )}
                          </Stack>
                        </Box>
                      ))}
                    </Box>
                  );
                })}
              </Stack>
            )}
          </SectionCard>
  
          <SectionCard icon={CalendarViewWeekOutlinedIcon} title="Week preview">
            <WeeklyCalendar days={days} />
          </SectionCard>
        </Box>
  
        {/* 03: REQ-079 validation, REQ-080 mark ready, REQ-081 process, REQ-082 reopen */}
        {['draft', 'ready_for_review'].includes(schedule.status) && (
          <ValidationCard
            status={schedule.status}
            readiness={data.readiness ?? { canMarkReady: false, canProcess: false, issues: [] }}
            dirty={dirty}
            editable={editable}
            busy={moving}
            checking={checking}
            onCheck={handleCheck}
            onAction={() => setConfirm(schedule.status === 'draft' ? 'ready' : 'process')}
          />
        )}
        {schedule.status === 'processed' && (
          <SectionCard icon={LockOpenOutlinedIcon}
            title="Reopen schedule"
            description="Reopening makes the schedule a draft again and hides it from the student until it is marked ready again."
            actions={
              schedule.canReopen && (
                <Button
                  variant="outlined"
                  color="warning"
                  startIcon={<LockOpenOutlinedIcon />}
                  onClick={() => setReopen({ open: true, reason: '', error: '', busy: false })}
                >
                  Reopen schedule
                </Button>
              )
            }
          >
            <Typography color="textSecondary">
              {schedule.canReopen
                ? 'A reason is required. The student is told that the schedule was reopened.'
                : 'The advising deadline has passed, so only the Coordinator can reopen this schedule.'}
            </Typography>
          </SectionCard>
        )}
      </PageContainer>
    </Box>
  );
}
