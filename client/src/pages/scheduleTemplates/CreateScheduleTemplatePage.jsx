import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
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
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import {
  createScheduleTemplate,
  getTemplateOptions,
  getTemplateTerms,
} from '../../api/scheduleTemplates';
import { getErrorMessage } from '../../api/http';
import WeeklySchedule from '../../components/WeeklySchedule';
import { MAJORS, SLOT_TYPES, SLOT_TYPE_LABELS } from '../../utils/constants';
import {
  KIND_LABELS,
  clashList,
  courseProgress,
  findClash,
  needsAlternating,
  partnerSuggestions,
  placedSessions,
  remainingWork,
  slotLabel,
  toRequestCourses,
} from '../../utils/scheduleTemplate';

const SEMESTERS = Array.from({ length: 10 }, (_, i) => i + 1);
const MODE_LABELS = {
  weekly: 'Weekly',
  A: 'Every other week - Week A',
  B: 'Every other week - Week B',
};

function requirementText(plan, progress, type) {
  const parts = ['weekly', 'alternating']
    .filter((kind) => plan[type][kind] > 0)
    .map((kind) => `${progress[type][kind]}/${plan[type][kind]} ${KIND_LABELS[kind]}`);
  return `${SLOT_TYPE_LABELS[type]}: ${parts.join(' + ')}`;
}

function isTypeDone(plan, progress, type) {
  return (
    progress[type].weekly === plan[type].weekly &&
    progress[type].alternating === plan[type].alternating
  );
}

function CourseCard({ course, picks, placed, onPick, onFindPartner }) {
  const progress = courseProgress(course, picks);
  const typesNeeded = course.plan
    ? SLOT_TYPES.filter((t) => course.plan[t].weekly + course.plan[t].alternating > 0)
    : [];

  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
      <Typography variant="subtitle1" fontWeight={600}>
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

      {needsAlternating(course) && (
        <Alert
          severity="info"
          sx={{ mb: 1 }}
          action={
            <Button color="inherit" size="small" onClick={() => onFindPartner(course)}>
              Find partner
            </Button>
          }
        >
          Odd hours: this course needs a session every other week. It can share a time with another
          course that also needs one, in alternating weeks (week A and week B).
        </Alert>
      )}

      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Type</TableCell>
            <TableCell>Group</TableCell>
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
            const weeklyClash = !mode && findClash(slot, 'weekly', placed);
            return (
              <TableRow key={slot._id} selected={Boolean(mode)}>
                <TableCell>{SLOT_TYPE_LABELS[slot.type]}</TableCell>
                <TableCell>{slot.groupNumber}</TableCell>
                <TableCell>
                  {slot.day} {slot.startTime}-{slot.endTime}
                  {weeklyClash && (
                    <Typography variant="caption" color="warning.main" display="block">
                      Clashes with {slotLabel(weeklyClash.courseCode, weeklyClash.slot)}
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
                    onChange={(e) => onPick(slot._id, e.target.value)}
                    slotProps={{ select: { displayEmpty: true } }}
                  >
                    <MenuItem value="">Not used</MenuItem>
                    {modes.map((m) => (
                      <MenuItem key={m} value={m} disabled={Boolean(findClash(slot, m, placed))}>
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
    </Paper>
  );
}

function PartnerDialog({ course, options, picks, onApply, onClose }) {
  const suggestions = course ? partnerSuggestions(course, options, picks) : [];
  return (
    <Dialog open={Boolean(course)} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Alternating partner for {course?.courseCode}</DialogTitle>
      <DialogContent>
        {suggestions.length === 0 ? (
          <Alert severity="info">
            No matching times: no other course needing an every-other-week session has a free slot
            at the same time. Pick a slot for this course as week A or week B on its own.
          </Alert>
        ) : (
          <List dense>
            {suggestions.map(({ mine, partner, theirs }) => (
              <ListItem
                key={`${mine._id}-${theirs._id}`}
                secondaryAction={
                  <Button size="small" onClick={() => onApply(mine, theirs)}>
                    Use
                  </Button>
                }
              >
                <ListItemText
                  primary={`${course.courseCode} week A + ${partner.courseCode} week B`}
                  secondary={`${mine.day} ${mine.startTime}-${mine.endTime} (rooms ${mine.room} / ${theirs.room})`}
                />
              </ListItem>
            ))}
          </List>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

// REQ-028: the Coordinator builds the standard weekly schedule of one normal-student group.
export default function CreateScheduleTemplatePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [terms, setTerms] = useState([]);
  const [termsError, setTermsError] = useState('');
  const [cohort, setCohort] = useState({
    term: location.state?.term ?? '',
    major: '',
    semester: '',
    groupNumber: '',
  });
  const [loaded, setLoaded] = useState({ key: null, options: null, error: '' });
  const [picks, setPicks] = useState({});
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [partnerFor, setPartnerFor] = useState(null);

  const { term, major, semester } = cohort;
  const cohortKey = term && major && semester ? `${term}|${major}|${semester}` : null;

  useEffect(() => {
    getTemplateTerms()
      .then(setTerms)
      .catch((e) => setTermsError(getErrorMessage(e)));
  }, []);

  useEffect(() => {
    if (!cohortKey) return undefined;
    let active = true;
    getTemplateOptions({ term, major, semester })
      .then((list) => active && setLoaded({ key: cohortKey, options: list, error: '' }))
      .catch(
        (e) => active && setLoaded({ key: cohortKey, options: null, error: getErrorMessage(e) }),
      );
    return () => {
      active = false;
    };
  }, [cohortKey, term, major, semester]);

  // Courses belong to the cohort they were loaded for, so a stale answer is never shown.
  const isCurrent = cohortKey !== null && loaded.key === cohortKey;
  const options = isCurrent ? loaded.options : null;
  const loading = cohortKey !== null && !isCurrent;
  const error = termsError || (isCurrent ? loaded.error : '');

  const placed = useMemo(() => placedSessions(options ?? [], picks), [options, picks]);
  const remaining = useMemo(() => remainingWork(options ?? [], picks), [options, picks]);
  const clashes = useMemo(() => clashList(options ?? [], picks), [options, picks]);

  const groupNumber = Number(cohort.groupNumber);
  const groupValid = Number.isInteger(groupNumber) && groupNumber >= 1;
  const hasPicks = placed.length > 0;
  const canSaveDraft = groupValid && hasPicks && clashes.length === 0 && !saving;
  const canPublish = groupValid && options?.length > 0 && remaining.length === 0 && !saving;

  const setField = (field) => (e) => {
    const value = e.target.value;
    setCohort((c) => ({ ...c, [field]: value }));
    if (field !== 'groupNumber') setPicks({});
  };

  const pick = (slotId, mode) =>
    setPicks((current) => {
      const next = { ...current };
      if (mode) next[slotId] = mode;
      else delete next[slotId];
      return next;
    });

  const applyPartner = (mine, theirs) => {
    setPicks((current) => ({ ...current, [mine._id]: 'A', [theirs._id]: 'B' }));
    setPartnerFor(null);
  };

  const save = async (publish) => {
    setSaving(true);
    setSaveError(null);
    try {
      await createScheduleTemplate({
        term,
        major,
        semester: Number(semester),
        groupNumber,
        publish,
        courses: toRequestCourses(options, picks),
      });
      navigate('/schedule-templates', {
        state: {
          term,
          notice: `Template for ${major} semester ${semester} group ${groupNumber} ${
            publish ? 'published' : 'saved as a draft'
          }.`,
        },
      });
    } catch (e) {
      setSaveError({ message: getErrorMessage(e), details: e.response?.data?.details ?? [] });
      setSaving(false);
    }
  };

  const previewSessions = placed.map(({ courseCode, slot, week }) => ({
    key: slot._id,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    title: courseCode,
    subtitle: `${SLOT_TYPE_LABELS[slot.type]} - ${slot.room}`,
    week,
  }));

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2 }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          Create schedule template
        </Typography>
        <Button component={RouterLink} to="/schedule-templates" state={{ term }}>
          Back to templates
        </Button>
      </Box>

      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" gutterBottom>
          Which group is this template for?
        </Typography>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
          <TextField
            select
            label="Term"
            value={term}
            onChange={setField('term')}
            sx={{ minWidth: 200 }}
          >
            {terms.map((t) => (
              <MenuItem key={t._id} value={t._id}>
                {t.season} {t.academicYear}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Major"
            value={major}
            onChange={setField('major')}
            sx={{ minWidth: 140 }}
          >
            {MAJORS.map((m) => (
              <MenuItem key={m} value={m}>
                {m}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Semester"
            value={semester}
            onChange={setField('semester')}
            sx={{ minWidth: 140 }}
          >
            {SEMESTERS.map((s) => (
              <MenuItem key={s} value={s}>
                {s}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Study group number"
            type="number"
            value={cohort.groupNumber}
            onChange={setField('groupNumber')}
            error={cohort.groupNumber !== '' && !groupValid}
            helperText={
              cohort.groupNumber !== '' && !groupValid ? 'Enter a whole number, 1 or more' : ' '
            }
            slotProps={{ htmlInput: { min: 1, step: 1 } }}
            sx={{ minWidth: 180 }}
          />
        </Stack>
      </Paper>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {(!term || !major || !semester) && !error && (
        <Alert severity="info">
          Choose a term, major and semester to see the courses to schedule.
        </Alert>
      )}
      {loading && <CircularProgress />}
      {!loading && options?.length === 0 && (
        <Alert severity="info">
          There are no published offerings for this term, major and semester. The Administrator has
          to create and publish them first.
        </Alert>
      )}

      {!loading && options?.length > 0 && (
        <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', lg: 'row' } }}>
          <Box sx={{ flex: 3, minWidth: 0 }}>
            {options.map((course) => (
              <CourseCard
                key={course.offeringId}
                course={course}
                picks={picks}
                placed={placed}
                onPick={pick}
                onFindPartner={setPartnerFor}
              />
            ))}
          </Box>

          <Box sx={{ flex: 2, minWidth: 0 }}>
            <Paper sx={{ p: 2, mb: 2, position: { lg: 'sticky' }, top: { lg: 80 } }}>
              <Typography variant="subtitle1" gutterBottom>
                Weekly preview
              </Typography>
              <WeeklySchedule sessions={previewSessions} />

              <Typography variant="subtitle1" sx={{ mt: 2 }}>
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

              <Stack direction="row" spacing={1} sx={{ mt: 2, justifyContent: 'flex-end' }}>
                <Button component={RouterLink} to="/schedule-templates" state={{ term }}>
                  Cancel
                </Button>
                <Button variant="outlined" disabled={!canSaveDraft} onClick={() => save(false)}>
                  Save as draft
                </Button>
                <Button variant="contained" disabled={!canPublish} onClick={() => save(true)}>
                  Publish
                </Button>
              </Stack>
              {!groupValid && (
                <Typography variant="caption" color="text.secondary" display="block" align="right">
                  Enter the study group number to save.
                </Typography>
              )}
            </Paper>
          </Box>
        </Box>
      )}

      <PartnerDialog
        course={partnerFor}
        options={options ?? []}
        picks={picks}
        onApply={applyPartner}
        onClose={() => setPartnerFor(null)}
      />
    </>
  );
}
