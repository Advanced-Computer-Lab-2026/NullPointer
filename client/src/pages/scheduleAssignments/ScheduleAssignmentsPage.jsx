import { useEffect, useState } from 'react';
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  InputLabel,
  LinearProgress,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import {
  assignStudent,
  autoAssign,
  getAssignmentTerms,
  getCohort,
} from '../../api/scheduleAssignments';
import { getErrorMessage } from '../../api/http';
import { MAJORS } from '../../utils/constants';

// Semesters offered in the selectors, matching the rest of the app (1 to 10).
const SEMESTERS = Array.from({ length: 10 }, (_, index) => index + 1);

// Hides text visually while keeping it available to screen readers.
const visuallyHidden = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
};

// Builds the label shown for a term, for example "2026/2027 Winter".
function termLabel(term) {
  return `${term.academicYear} ${term.season}`;
}

// Turns an API error into one message, appending the server's field details when present.
function describeError(error) {
  const message = getErrorMessage(error);
  const details = error?.response?.data?.details;
  if (!Array.isArray(details) || details.length === 0) return message;
  return `${message}: ${details.map((detail) => detail.message).join('; ')}`;
}

// Counts the students assigned per group in an auto-assign result, sorted by group number.
function countPerGroup(assigned) {
  const counts = new Map();
  assigned.forEach((entry) => {
    counts.set(entry.groupNumber, (counts.get(entry.groupNumber) ?? 0) + 1);
  });
  return [...counts.entries()].sort((a, b) => a[0] - b[0]);
}

// Shows a number with the singular or plural form of a word, for example "1 student".
function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// One compact summary card for a published group: its student count and remaining seats.
function GroupCard({ group }) {
  return (
    <Paper variant="outlined" sx={{ px: 2, py: 1.5 }}>
      <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
        Group {group.groupNumber}
      </Typography>
      <Typography variant="body2">{plural(group.studentCount, 'student')}</Typography>
      {group.seatsLeft === 0 ? (
        <Chip label="No seats left" color="warning" size="small" sx={{ mt: 0.5 }} />
      ) : (
        <Typography variant="body2" color="text.secondary">
          Seats left: {group.seatsLeft ?? 'not available'}
        </Typography>
      )}
    </Paper>
  );
}

// Result of an auto-assign run: how many students went to each group and who could not be assigned.
function AutoResultAlert({ result, onClose }) {
  const perGroup = countPerGroup(result.assigned);
  const severity = result.failed.length > 0 ? 'warning' : 'success';
  return (
    <Alert severity={severity} onClose={onClose} sx={{ mb: 2 }}>
      <AlertTitle>Auto-assign finished</AlertTitle>
      <Typography variant="body2">
        {result.assigned.length === 0
          ? 'No students were assigned.'
          : `Assigned ${plural(result.assigned.length, 'student')}: ${perGroup
              .map(([groupNumber, count]) => `group ${groupNumber}: ${count}`)
              .join(', ')}.`}
      </Typography>
      {result.failed.length > 0 && (
        <>
          <Typography variant="body2" sx={{ mt: 1 }}>
            Not assigned ({result.failed.length}):
          </Typography>
          <Box component="ul" sx={{ my: 0.5, pl: 3 }}>
            {result.failed.map((entry) => (
              <li key={entry.student._id}>
                <Typography variant="body2">
                  {entry.student.fullName} ({entry.student.studentId}): {entry.reason}
                </Typography>
              </li>
            ))}
          </Box>
        </>
      )}
    </Alert>
  );
}

// REQ-030: the Coordinator assigns or reassigns normal students of a major and semester to a
// published standard schedule group, one by one or with a balanced auto-assign.
export default function ScheduleAssignmentsPage() {
  const [termsResult, setTermsResult] = useState(null); // { terms, error } once loaded
  const [termChoice, setTermChoice] = useState('');
  const [major, setMajor] = useState('');
  const [semester, setSemester] = useState('');
  const [version, setVersion] = useState(0); // bump to load the cohort again
  const [cohortResult, setCohortResult] = useState({
    key: '',
    selection: '',
    data: null,
    error: '',
  });
  const [rowGroups, setRowGroups] = useState({}); // student _id -> group picked in that row
  const [rowErrors, setRowErrors] = useState({}); // student _id -> server message for that row
  const [savingId, setSavingId] = useState('');
  const [notice, setNotice] = useState('');
  const [pendingMove, setPendingMove] = useState(null); // { student, groupNumber } awaiting confirm
  const [autoOpen, setAutoOpen] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoResult, setAutoResult] = useState(null);
  const [autoError, setAutoError] = useState('');

  // Loads the terms once; the stale-response flag stops updates after the page unmounts.
  useEffect(() => {
    let active = true;
    getAssignmentTerms()
      .then((terms) => active && setTermsResult({ terms, error: '' }))
      .catch((e) => active && setTermsResult({ terms: [], error: describeError(e) }));
    return () => {
      active = false;
    };
  }, []);

  const terms = termsResult?.terms ?? [];
  const term = terms.some((t) => t._id === termChoice) ? termChoice : (terms[0]?._id ?? '');
  const selection = term && major && semester ? `${term}|${major}|${semester}` : '';
  const cohortKey = selection ? `${selection}|${version}` : '';

  // Loads the cohort whenever the term, major, semester or reload counter changes.
  useEffect(() => {
    if (!cohortKey) return undefined;
    let active = true;
    getCohort({ term, major, semester })
      .then((data) => active && setCohortResult({ key: cohortKey, selection, data, error: '' }))
      .catch(
        (e) =>
          active &&
          setCohortResult({ key: cohortKey, selection, data: null, error: describeError(e) }),
      );
    return () => {
      active = false;
    };
  }, [cohortKey, selection, term, major, semester]);

  const sameSelection = Boolean(selection) && cohortResult.selection === selection;
  const cohort = sameSelection ? cohortResult.data : null;
  const cohortError = sameSelection ? cohortResult.error : '';
  const cohortLoading = Boolean(cohortKey) && cohortResult.key !== cohortKey;
  const groups = cohort?.groups ?? [];
  const students = cohort?.students ?? [];
  const unassignedCount = students.filter((s) => !s.assigned).length;
  const mutating = autoRunning || Boolean(savingId);
  const busy = cohortLoading || mutating;

  // Clears row picks and messages that belong to the previous cohort.
  const resetFeedback = () => {
    setRowGroups({});
    setRowErrors({});
    setNotice('');
    setAutoResult(null);
    setAutoError('');
  };

  // Changes the term and forgets feedback from the previous cohort.
  const handleTerm = (event) => {
    resetFeedback();
    setTermChoice(event.target.value);
  };

  // Changes the major and forgets feedback from the previous cohort.
  const handleMajor = (event) => {
    resetFeedback();
    setMajor(event.target.value);
  };

  // Changes the semester and forgets feedback from the previous cohort.
  const handleSemester = (event) => {
    resetFeedback();
    setSemester(event.target.value);
  };

  // Loads the current cohort again (for example after another coordinator changed it).
  const reload = () => setVersion((v) => v + 1);

  // Reads the group picked in a row, ignoring a pick that is no longer a published group.
  const pickedGroup = (student) => {
    const value = rowGroups[student._id];
    return groups.some((g) => g.groupNumber === value) ? value : '';
  };

  // Stores the group picked in one row and clears that row's previous error.
  const handleRowGroup = (student) => (event) => {
    setRowGroups((prev) => ({ ...prev, [student._id]: event.target.value }));
    setRowErrors((prev) => ({ ...prev, [student._id]: '' }));
  };

  // Sends the assignment for one student; on failure the server message stays on that row.
  const runAssign = (student, groupNumber) => {
    setPendingMove(null);
    setSavingId(student._id);
    setNotice('');
    setRowErrors((prev) => ({ ...prev, [student._id]: '' }));
    assignStudent(student._id, { term, groupNumber })
      .then((result) => {
        const name = result.student?.fullName ?? student.fullName;
        setNotice(
          result.previousGroupNumber
            ? `${name} moved from group ${result.previousGroupNumber} to group ${result.groupNumber}.`
            : `${name} assigned to group ${result.groupNumber}.`,
        );
        setRowGroups((prev) => {
          const next = { ...prev };
          delete next[student._id];
          return next;
        });
        reload();
      })
      .catch((e) => setRowErrors((prev) => ({ ...prev, [student._id]: describeError(e) })))
      .finally(() => setSavingId(''));
  };

  // Assigns directly, or asks for confirmation first when the student already has a group.
  const handleAssignClick = (student) => {
    const groupNumber = pickedGroup(student);
    if (!groupNumber) return;
    if (student.assigned) setPendingMove({ student, groupNumber });
    else runAssign(student, groupNumber);
  };

  // Runs the balanced auto-assign for the cohort, shows its result and reloads the cohort.
  const runAutoAssign = () => {
    setAutoOpen(false);
    setAutoRunning(true);
    setAutoResult(null);
    setAutoError('');
    setNotice('');
    autoAssign({ term, major, semester })
      .then((result) => {
        setAutoResult(result);
        reload();
      })
      .catch((e) => setAutoError(describeError(e)))
      .finally(() => setAutoRunning(false));
  };

  return (
    <>
      <Typography variant="h5" component="h1" gutterBottom>
        Assign Students to Schedule Groups
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Each student gets a schedule from the published template of the group they are assigned to.
      </Typography>

      {!termsResult && <CircularProgress aria-label="Loading terms" />}
      {termsResult?.error && <Alert severity="error">{termsResult.error}</Alert>}
      {termsResult && !termsResult.error && terms.length === 0 && (
        <Alert severity="info">No terms found.</Alert>
      )}

      {terms.length > 0 && (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3 }}>
          <FormControl size="small" sx={{ minWidth: { sm: 200 } }} disabled={mutating}>
            <InputLabel id="assign-term-label">Term</InputLabel>
            <Select labelId="assign-term-label" label="Term" value={term} onChange={handleTerm}>
              {terms.map((t) => (
                <MenuItem key={t._id} value={t._id}>
                  {termLabel(t)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: { sm: 140 } }} disabled={mutating}>
            <InputLabel id="assign-major-label">Major</InputLabel>
            <Select labelId="assign-major-label" label="Major" value={major} onChange={handleMajor}>
              {MAJORS.map((m) => (
                <MenuItem key={m} value={m}>
                  {m}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: { sm: 140 } }} disabled={mutating}>
            <InputLabel id="assign-semester-label">Semester</InputLabel>
            <Select
              labelId="assign-semester-label"
              label="Semester"
              value={semester}
              onChange={handleSemester}
            >
              {SEMESTERS.map((n) => (
                <MenuItem key={n} value={n}>
                  {n}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Stack>
      )}

      {terms.length > 0 && !selection && (
        <Alert severity="info">Choose a major and a semester to see the students.</Alert>
      )}

      {selection && cohortLoading && !cohort && (
        <CircularProgress aria-label="Loading students" sx={{ display: 'block', my: 2 }} />
      )}
      {cohortError && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={reload} disabled={busy}>
              Retry
            </Button>
          }
        >
          {cohortError}
        </Alert>
      )}

      {cohort && (
        <>
          {cohortLoading && <LinearProgress aria-label="Refreshing students" sx={{ mb: 2 }} />}
          {notice && (
            <Alert severity="success" onClose={() => setNotice('')} sx={{ mb: 2 }}>
              {notice}
            </Alert>
          )}
          {autoError && (
            <Alert severity="error" onClose={() => setAutoError('')} sx={{ mb: 2 }}>
              {autoError}
            </Alert>
          )}
          {autoResult && (
            <AutoResultAlert result={autoResult} onClose={() => setAutoResult(null)} />
          )}

          <Typography variant="h6" component="h2" gutterBottom>
            Published groups
          </Typography>
          {groups.length === 0 ? (
            <Alert severity="info" sx={{ mb: 3 }}>
              No published templates for this major and semester in this term. Publish a template
              first.
            </Alert>
          ) : (
            <Stack direction="row" flexWrap="wrap" useFlexGap spacing={2} sx={{ mb: 3 }}>
              {groups.map((g) => (
                <GroupCard key={g.templateId} group={g} />
              ))}
            </Stack>
          )}

          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            alignItems={{ xs: 'stretch', sm: 'center' }}
            justifyContent="space-between"
            sx={{ mb: 2 }}
          >
            <Typography variant="h6" component="h2">
              Students ({students.length}, {unassignedCount} not assigned)
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <Button variant="outlined" onClick={reload} disabled={busy}>
                Reload
              </Button>
              {groups.length > 0 && (
                <Button
                  variant="contained"
                  onClick={() => setAutoOpen(true)}
                  disabled={busy || unassignedCount === 0}
                  startIcon={autoRunning ? <CircularProgress size={16} color="inherit" /> : null}
                >
                  Auto-assign unassigned students ({unassignedCount})
                </Button>
              )}
            </Stack>
          </Stack>

          {students.length === 0 ? (
            <Alert severity="info">No eligible normal students for this major and semester.</Alert>
          ) : (
            <TableContainer component={Paper}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Student ID</TableCell>
                    <TableCell>Name</TableCell>
                    <TableCell>Email</TableCell>
                    <TableCell>Current group</TableCell>
                    {groups.length > 0 && <TableCell>Assign to group</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {students.map((s) => {
                    const picked = pickedGroup(s);
                    const labelId = `assign-group-for-${s._id}`;
                    const rowError = rowErrors[s._id];
                    const saving = savingId === s._id;
                    return (
                      <TableRow key={s._id}>
                        <TableCell>{s.studentId}</TableCell>
                        <TableCell>{s.fullName}</TableCell>
                        <TableCell>{s.email}</TableCell>
                        <TableCell>
                          {s.assigned && s.groupNumber != null ? (
                            `Group ${s.groupNumber}`
                          ) : (
                            <Typography variant="body2" color="text.secondary" component="span">
                              Not assigned
                            </Typography>
                          )}
                        </TableCell>
                        {groups.length > 0 && (
                          <TableCell>
                            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
                              <FormControl size="small" sx={{ minWidth: 140 }} disabled={busy}>
                                <InputLabel id={`${labelId}-visible`}>Group</InputLabel>
                                <Box component="span" id={labelId} sx={visuallyHidden}>
                                  New group for {s.fullName}
                                </Box>
                                <Select
                                  labelId={labelId}
                                  label="Group"
                                  value={picked}
                                  onChange={handleRowGroup(s)}
                                >
                                  {groups.map((g) => (
                                    <MenuItem
                                      key={g.templateId}
                                      value={g.groupNumber}
                                      disabled={s.assigned && g.groupNumber === s.groupNumber}
                                    >
                                      Group {g.groupNumber}
                                      {s.assigned && g.groupNumber === s.groupNumber
                                        ? ' (current)'
                                        : ''}
                                      {g.seatsLeft === 0 ? ' (no seats left)' : ''}
                                    </MenuItem>
                                  ))}
                                </Select>
                              </FormControl>
                              <Button
                                variant="outlined"
                                onClick={() => handleAssignClick(s)}
                                disabled={busy || !picked}
                                aria-label={`${s.assigned ? 'Reassign' : 'Assign'} ${s.fullName}`}
                                startIcon={
                                  saving ? <CircularProgress size={16} color="inherit" /> : null
                                }
                              >
                                {s.assigned ? 'Reassign' : 'Assign'}
                              </Button>
                            </Stack>
                            {rowError && (
                              <Alert severity="error" sx={{ mt: 1 }}>
                                {rowError}
                              </Alert>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </>
      )}

      <Dialog
        open={autoOpen}
        onClose={() => setAutoOpen(false)}
        aria-labelledby="auto-assign-title"
        aria-describedby="auto-assign-text"
      >
        <DialogTitle id="auto-assign-title">
          Auto-assign {plural(unassignedCount, 'student')}?
        </DialogTitle>
        <DialogContent>
          <DialogContentText id="auto-assign-text">
            Only students who are not assigned yet are assigned; students already in a group stay
            where they are. They are spread over the {plural(groups.length, 'published group')} so
            the group sizes stay balanced. A student who cannot be placed, for example because a
            slot is full, is listed with the reason.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAutoOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={runAutoAssign}>
            Auto-assign
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(pendingMove)}
        onClose={() => setPendingMove(null)}
        aria-labelledby="reassign-title"
        aria-describedby="reassign-text"
      >
        <DialogTitle id="reassign-title">Reassign student?</DialogTitle>
        <DialogContent>
          <DialogContentText id="reassign-text">
            {pendingMove &&
              `Move ${pendingMove.student.fullName} from group ${pendingMove.student.groupNumber} to group ${pendingMove.groupNumber}?`}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingMove(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => runAssign(pendingMove.student, pendingMove.groupNumber)}
          >
            Move
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
