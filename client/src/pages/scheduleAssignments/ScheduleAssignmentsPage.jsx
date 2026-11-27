import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import {
  assignStudent,
  autoAssign,
  getAssignmentTerms,
  getCohort,
} from '../../api/scheduleAssignments';
import { getErrorMessage } from '../../api/http';
import { MAJORS } from '../../utils/constants';
import {
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatusChip,
  useNotify,
  useUrlListState,
} from '../../ui';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import PublishedWithChangesOutlinedIcon from '@mui/icons-material/PublishedWithChangesOutlined';

// Semesters offered in the selectors, matching the rest of the app (1 to 10).
const SEMESTERS = Array.from({ length: 10 }, (_, index) => index + 1);

// Hides text visually while keeping it available to screen readers.
const visuallyHidden = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  padding: 0,
  border: 0,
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

// One sentence about an auto-assign result, for the message and the summary.
function autoSummary(result) {
  if (result.assigned.length === 0) return 'No students were assigned.';
  const perGroup = countPerGroup(result.assigned)
    .map(([groupNumber, count]) => `group ${groupNumber}: ${count}`)
    .join(', ');
  return `Assigned ${plural(result.assigned.length, 'student')} (${perGroup}).`;
}

// REQ-030: the Coordinator assigns or reassigns normal students of a major and semester to a published standard
// schedule group, one by one or with a balanced auto-assign. The term, major and semester are kept in the URL.
export default function ScheduleAssignmentsPage() {
  const notify = useNotify();
  const [, setSearchParams] = useSearchParams();
  const { values, setValue } = useUrlListState({
    term: '',
    major: '',
    semester: '',
    q: '',
    group: '',
  });
  const [termsVersion, setTermsVersion] = useState(0);
  const [termsResult, setTermsResult] = useState({ version: -1, terms: [], error: '' });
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
  const [pendingMove, setPendingMove] = useState(null); // { student, groupNumber } awaiting confirm
  const [autoOpen, setAutoOpen] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoResult, setAutoResult] = useState(null); // { selection, result } of the last auto-assign

  // Loads the terms; a stale response is ignored after cleanup.
  useEffect(() => {
    let active = true;
    getAssignmentTerms()
      .then((terms) => {
        if (active) setTermsResult({ version: termsVersion, terms: terms ?? [], error: '' });
      })
      .catch((e) => {
        if (active) setTermsResult({ version: termsVersion, terms: [], error: describeError(e) });
      });
    return () => {
      active = false;
    };
  }, [termsVersion]);

  const termsLoading = termsResult.version !== termsVersion;
  const terms = termsLoading ? [] : termsResult.terms;
  const term = terms.find((t) => t._id === values.term)?._id ?? terms[0]?._id ?? '';
  const major = MAJORS.includes(values.major) ? values.major : '';
  const semester = SEMESTERS.includes(Number(values.semester)) ? Number(values.semester) : '';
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

  // Data and feedback belong to the selection they were made for, so nothing stale is shown after a change.
  const sameSelection = Boolean(selection) && cohortResult.selection === selection;
  const cohort = sameSelection ? cohortResult.data : null;
  const cohortError = sameSelection ? cohortResult.error : '';
  const cohortLoading = Boolean(cohortKey) && cohortResult.key !== cohortKey;
  const groups = cohort?.groups ?? [];
  const students = cohort?.students ?? [];
  const unassignedCount = students.filter((s) => !s.assigned).length;
  const mutating = autoRunning || Boolean(savingId);
  const busy = cohortLoading || mutating;
  const lastAuto = autoResult?.selection === selection ? autoResult.result : null;

  // The search (name, student ID or email) and the group filter narrow the table; the counts stay for the cohort.
  const query = values.q.trim().toLowerCase();
  // A group filter that is not a group of this cohort (for example after changing the semester) is ignored.
  const groupFilter =
    values.group === 'none' || groups.some((g) => String(g.groupNumber) === values.group)
      ? values.group
      : '';
  const visibleStudents = students.filter((s) => {
    if (groupFilter === 'none' && s.assigned) return false;
    if (groupFilter && groupFilter !== 'none' && String(s.groupNumber) !== groupFilter)
      return false;
    if (!query) return true;
    return [s.fullName, s.studentId, s.email].some((text) =>
      String(text ?? '')
        .toLowerCase()
        .includes(query),
    );
  });
  const filtering = Boolean(query || groupFilter);

  // Changes one filter and forgets the row picks and messages of the previous cohort.
  const changeFilter = (key) => (event) => {
    setRowGroups({});
    setRowErrors({});
    setValue(key, event.target.value);
  };

  // Clears the search and the group filter of the students table.
  // Both are removed in ONE URL update: two updates in a row would let the second restore the first from a stale URL.
  const clearStudentFilters = () =>
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('q');
        next.delete('group');
        return next;
      },
      { replace: true },
    );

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

  // Sends the assignment for one student; the result is announced, and a failure also stays on that row.
  const runAssign = (student, groupNumber) => {
    setSavingId(student._id);
    setRowErrors((prev) => ({ ...prev, [student._id]: '' }));
    assignStudent(student._id, { term, groupNumber })
      .then((result) => {
        const name = result.student?.fullName ?? student.fullName;
        notify.success(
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
      .catch((e) => {
        const message = describeError(e);
        setRowErrors((prev) => ({ ...prev, [student._id]: message }));
        notify.error(`Could not assign ${student.fullName}. ${message}`);
      })
      .finally(() => {
        setSavingId('');
        setPendingMove(null);
      });
  };

  // Assigns directly, or asks for confirmation first when the student already has a group.
  const handleAssignClick = (student) => {
    const groupNumber = pickedGroup(student);
    if (!groupNumber) return;
    if (student.assigned) setPendingMove({ student, groupNumber });
    else runAssign(student, groupNumber);
  };

  // Runs the balanced auto-assign for the cohort, announces the result and reloads the cohort.
  const runAutoAssign = () => {
    setAutoRunning(true);
    autoAssign({ term, major, semester })
      .then((result) => {
        setAutoResult({ selection, result });
        if (result.failed.length > 0) {
          notify.warning(
            `${autoSummary(result)} ${plural(result.failed.length, 'student')} could not be assigned. See the list below.`,
          );
        } else {
          notify.success(autoSummary(result));
        }
        reload();
      })
      .catch((e) => notify.error(`Could not auto-assign. ${describeError(e)}`))
      .finally(() => {
        setAutoRunning(false);
        setAutoOpen(false);
      });
  };

  const columns = [
    {
      key: 'studentId',
      header: 'Student ID',
      render: (s) => (
        <Box component="span" sx={(t) => ({ fontFamily: t.typography.fontFamilyMono })}>
          {s.studentId}
        </Box>
      ),
    },
    { key: 'name', header: 'Name', render: (s) => s.fullName },
    { key: 'email', header: 'Email', render: (s) => s.email },
    {
      key: 'group',
      header: 'Current group',
      render: (s) =>
        s.assigned && s.groupNumber != null ? (
          `Group ${s.groupNumber}`
        ) : (
          <StatusChip status="not assigned" label="Not assigned" />
        ),
    },
  ];
  if (groups.length > 0) {
    columns.push({
      key: 'assign',
      header: 'Assign to group',
      render: (s) => {
        const picked = pickedGroup(s);
        const labelId = `assign-group-for-${s._id}`;
        const rowError = rowErrors[s._id];
        return (
          <Box>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
              <FormControl size="small" sx={{ minWidth: 120 }} disabled={busy}>
                <InputLabel id={`${labelId}-visible`}>Group</InputLabel>
                <Box component="span" id={labelId} sx={visuallyHidden}>
                  New group for {s.fullName}
                </Box>
                <Select labelId={labelId} label="Group" value={picked} onChange={handleRowGroup(s)}>
                  {groups.map((g) => (
                    <MenuItem
                      key={g.templateId}
                      value={g.groupNumber}
                      disabled={s.assigned && g.groupNumber === s.groupNumber}
                    >
                      Group {g.groupNumber}
                      {s.assigned && g.groupNumber === s.groupNumber ? ' (current)' : ''}
                      {g.seatsLeft === 0 ? ' (no seats left)' : ''}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <Button
                variant="outlined"
                onClick={() => handleAssignClick(s)}
                disabled={busy || !picked}
                loading={savingId === s._id && !pendingMove}
                aria-label={`${s.assigned ? 'Reassign' : 'Assign'} ${s.fullName}`}
              >
                {s.assigned ? 'Reassign' : 'Assign'}
              </Button>
            </Stack>
            {rowError && (
              <Typography variant="caption" color="error.main" display="block" sx={{ mt: 0.5 }}>
                {rowError}
              </Typography>
            )}
          </Box>
        );
      },
    });
  }

  return (
    <PageContainer>
      <PageHeader
        title="Assign students"
        description="Put each normal student in a published schedule group. They get the schedule of that group's template."
      />

      {termsLoading && (
        <LoadingState variant="sections" sections={[{ kind: 'form', fields: 3, columns: 3 }]} />
      )}

      {!termsLoading && termsResult.error && (
        <ErrorState
          title="Could not load the terms"
          message={termsResult.error}
          onRetry={() => setTermsVersion((v) => v + 1)}
        />
      )}

      {!termsLoading && !termsResult.error && terms.length === 0 && (
        <EmptyState
          title="No academic terms yet"
          description="Students are assigned per term. The Administrator creates the terms first."
        />
      )}

      {terms.length > 0 && (
        <SectionCard icon={GroupsOutlinedIcon} title="Cohort" description="Choose the term, major and semester to assign.">
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              label="Term"
              value={term}
              onChange={changeFilter('term')}
              disabled={mutating}
              sx={{ flex: 2 }}
            >
              {terms.map((t) => (
                <MenuItem key={t._id} value={t._id}>
                  {termLabel(t)}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Major"
              value={major}
              onChange={changeFilter('major')}
              disabled={mutating}
              sx={{ flex: 1 }}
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
              onChange={changeFilter('semester')}
              disabled={mutating}
              sx={{ flex: 1 }}
            >
              {SEMESTERS.map((n) => (
                <MenuItem key={n} value={n}>
                  {n}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </SectionCard>
      )}

      {terms.length > 0 && !selection && (
        <EmptyState
          title="Choose a major and a semester"
          description="The students of that major and semester, and the published groups they can join, appear here."
        />
      )}

      {selection && cohortError && (
        <ErrorState title="Could not load the students" message={cohortError} onRetry={reload} />
      )}

      {selection && !cohortError && !cohort && cohortLoading && <LoadingState variant="cards" />}

      {cohort && (
        <>
          <SectionCard icon={PublishedWithChangesOutlinedIcon}
            title="Published groups"
            description="Students can only join a group whose template is published."
          >
            {groups.length === 0 ? (
              <EmptyState
                icon={GroupsOutlinedIcon}
                title="No published groups"
                description="There is no published template for this major and semester in this term. Publish a template first, on the Schedule templates page."
              />
            ) : (
              <Box
                sx={{
                  display: 'grid',
                  gap: 2,
                  gridTemplateColumns: { xs: '1fr', sm: 'repeat(auto-fill, minmax(200px, 1fr))' },
                }}
              >
                {groups.map((g) => (
                  <StatCard
                    key={g.templateId}
                    icon={GroupsOutlinedIcon}
                    label={`Group ${g.groupNumber}`}
                    value={plural(g.studentCount, 'student')}
                    hint={
                      g.seatsLeft === 0
                        ? 'No seats left'
                        : `Seats left: ${g.seatsLeft ?? 'not available'}`
                    }
                    tone={g.seatsLeft === 0 ? 'warning' : 'primary'}
                  />
                ))}
              </Box>
            )}
          </SectionCard>

          <SectionCard icon={PeopleAltOutlinedIcon}
            title="Students"
            description={`${plural(students.length, 'student')}, ${unassignedCount} not assigned. Pick a group in a row to assign or move that student.`}
            actions={
              <>
                <Button
                  variant="outlined"
                  onClick={reload}
                  disabled={busy}
                  loading={cohortLoading && Boolean(cohort)}
                >
                  Reload
                </Button>
                {groups.length > 0 && (
                  <Button
                    variant="contained"
                    onClick={() => setAutoOpen(true)}
                    disabled={busy || unassignedCount === 0}
                    loading={autoRunning}
                  >
                    Auto-assign unassigned ({unassignedCount})
                  </Button>
                )}
              </>
            }
            flush
          >
            <Stack spacing={2}>
              {lastAuto && lastAuto.failed.length > 0 && (
                <InlineAlert
                  severity="warning"
                  title="Some students could not be assigned"
                  onClose={() => setAutoResult(null)}
                >
                  {autoSummary(lastAuto)}
                  <Box component="ul" sx={{ my: 0.5, pl: 2.5 }}>
                    {lastAuto.failed.map((entry) => (
                      <li key={entry.student._id}>
                        {entry.student.fullName} ({entry.student.studentId}): {entry.reason}
                      </li>
                    ))}
                  </Box>
                </InlineAlert>
              )}
              {students.length > 0 && (
                <FilterBar
                  search={{
                    value: values.q,
                    onChange: (v) => setValue('q', v),
                    placeholder: 'Search by name, student ID or email',
                  }}
                  filters={[
                    {
                      name: 'group',
                      label: 'Current group',
                      value: groupFilter,
                      onChange: (v) => setValue('group', v),
                      options: [
                        { value: 'none', label: 'Not assigned' },
                        ...groups.map((g) => ({
                          value: String(g.groupNumber),
                          label: `Group ${g.groupNumber}`,
                        })),
                      ],
                    },
                  ]}
                  showReset={filtering}
                  onReset={clearStudentFilters}
                />
              )}
              <DataTable
                columns={columns}
                rows={visibleStudents}
                loading={cohortLoading && students.length === 0}
                emptyTitle={filtering ? 'No students match' : 'No eligible students'}
                emptyDescription={
                  filtering
                    ? 'Try another name, student ID or email, or clear the filters.'
                    : 'There are no normal students in this major and semester.'
                }
              />
            </Stack>
          </SectionCard>
        </>
      )}

      <ConfirmDialog
        open={autoOpen}
        title={`Auto-assign ${plural(unassignedCount, 'student')}?`}
        description={`Only students who are not assigned yet are assigned; students already in a group stay where they are. They are spread over the ${plural(groups.length, 'published group')} so the group sizes stay balanced, and each one gets that group's schedule. A student who cannot be placed, for example because a slot is full, is listed with the reason.`}
        confirmLabel="Auto-assign"
        loading={autoRunning}
        onClose={() => setAutoOpen(false)}
        onConfirm={runAutoAssign}
      />

      <ConfirmDialog
        open={Boolean(pendingMove)}
        title="Move this student?"
        description={
          pendingMove
            ? `${pendingMove.student.fullName} moves from group ${pendingMove.student.groupNumber} to group ${pendingMove.groupNumber}. Their schedule is replaced by the group ${pendingMove.groupNumber} schedule, and their seats in group ${pendingMove.student.groupNumber} are freed.`
            : ''
        }
        confirmLabel="Move student"
        loading={Boolean(pendingMove) && savingId === pendingMove?.student._id}
        onClose={() => setPendingMove(null)}
        onConfirm={() => runAssign(pendingMove.student, pendingMove.groupNumber)}
      />
    </PageContainer>
  );
}
