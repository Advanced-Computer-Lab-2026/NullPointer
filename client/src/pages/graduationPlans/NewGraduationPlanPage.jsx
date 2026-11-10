import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, MenuItem, Stack, TextField, Typography } from '@mui/material';
import dayjs from 'dayjs';
import { friendlyError } from '../../utils/friendlyError';
import { getAcademicHistory } from '../../api/academicHistory';
import {
  createGraduationPlan,
  getApprovedExitExam,
  getDraftGraduationPlan,
  updateGraduationPlan,
} from '../../api/graduationPlans';
import {
  DataTable,
  DetailsList,
  FormActions,
  InlineAlert,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatusChip,
  useNotify,
} from '../../ui';

// The three terms of a plan, in order. The credit-hour limit is NOT known here: the server checks it and says so.
const SEASONS = ['Winter', 'Spring', 'Summer'];

// Cancel leaves the page for Home: it is the one page that always makes sense, whatever the advisor was doing.
const HOME = '/';

// The server lists every problem in one message ("Cannot save the plan: a; b; c"): show them as a list.
const PROBLEMS_PREFIX = 'Cannot save the plan: ';
const splitProblems = (message) =>
  message.startsWith(PROBLEMS_PREFIX)
    ? message.slice(PROBLEMS_PREFIX.length).split('; ')
    : [message];

const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : null);

// The choices a saved draft holds (course code -> season), only for courses that are still remaining.
function choicesFromDraft(draft, remainingCourses) {
  const codes = new Set(remainingCourses.map((course) => course.code));
  const choices = {};
  for (const term of draft?.terms ?? []) {
    for (const code of term.courseCodes ?? []) {
      if (codes.has(code)) choices[code] = term.season;
    }
  }
  return choices;
}

// REQ-103 and REQ-104: an advisor creates, or later updates, the graduation plan of one of their advising students.
// The advisor puts every remaining course in Winter, Spring or Summer (only the seasons the course is offered in); the
// server checks the seasons, the prerequisite order and the credit-hour limit of each term and saves the plan as a
// draft that only this advisor sees. When the student already has a draft, it opens here and can be changed and saved.
export default function NewGraduationPlanPage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [searchParams] = useSearchParams();
  const [studentId, setStudentId] = useState(searchParams.get('student') ?? '');
  const [fieldErrors, setFieldErrors] = useState({});
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState(null); // { studentName, remainingCourses, remainingNote, exitExam }
  const [choices, setChoices] = useState({}); // course code -> season ('' = not assigned)
  const [problems, setProblems] = useState([]);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(null); // the saved draft plan: found when the student was loaded, or just saved
  const [foundEarlier, setFoundEarlier] = useState(false); // the draft was already saved before this visit

  // A new student ID starts over: the courses shown belong to the student that was loaded.
  const changeStudent = (value) => {
    setStudentId(value);
    setHistory(null);
    setChoices({});
    setDraft(null);
    setFoundEarlier(false);
    setProblems([]);
    setLoadError('');
    setFieldErrors({});
  };

  // Step 1: the student's remaining courses (REQ-054), the approved exit exam and the draft saved earlier, if any.
  const loadCourses = async (event) => {
    event.preventDefault();
    const ref = studentId.trim();
    if (!ref) {
      setFieldErrors({ studentId: 'Enter the ID of the student to plan for' });
      return;
    }
    setLoading(true);
    setLoadError('');
    setFieldErrors({});
    setDraft(null);
    setFoundEarlier(false);
    setProblems([]);
    try {
      const [data, exitExam, saved] = await Promise.all([
        getAcademicHistory(ref),
        getApprovedExitExam(ref),
        getDraftGraduationPlan(ref),
      ]);
      const remainingCourses = data.remainingCourses ?? [];
      setHistory({
        studentName: data.student?.fullName ?? ref,
        remainingCourses,
        remainingNote: data.remainingNote ?? null,
        exitExam,
      });
      setChoices(choicesFromDraft(saved, remainingCourses));
      setDraft(saved);
      setFoundEarlier(Boolean(saved));
    } catch (error) {
      setHistory(null);
      setLoadError(friendlyError(error));
    } finally {
      setLoading(false);
    }
  };

  const remaining = history?.remainingCourses ?? [];
  // An approved exit exam only counts for a FAILED remaining course (the server applies the same rule).
  const exitExam = history?.exitExam ?? null;
  const covered = exitExam
    ? remaining.find(
        (course) =>
          course.code.toLowerCase() === exitExam.courseCode.toLowerCase() &&
          course.status === 'failed',
      )
    : null;
  const chooseSeason = (code, season) => {
    setChoices((current) => ({ ...current, [code]: season }));
    setProblems([]);
  };

  // Courses of the saved draft that are not remaining any more (for example passed since): saving drops them.
  const remainingCodes = new Set(remaining.map((course) => course.code));
  const staleCodes = (draft?.terms ?? [])
    .flatMap((term) => term.courseCodes ?? [])
    .filter((code) => !remainingCodes.has(code));

  // What each term holds so far, from the choices.
  const termSummaries = SEASONS.map((season) => {
    const courses = remaining.filter((course) => choices[course.code] === season);
    return {
      season,
      courseCodes: courses.map((course) => course.code),
      creditHours: courses.reduce((sum, course) => sum + course.creditHours, 0),
    };
  });

  // Step 2: create the plan, or save the changes of the draft. Empty seasons are not sent.
  const savePlan = async (event) => {
    event.preventDefault();
    const terms = termSummaries
      .filter((term) => term.courseCodes.length > 0)
      .map(({ season, courseCodes }) => ({ season, courseCodes }));
    // A draft may be unfinished (even empty); a new plan needs at least one course.
    if (!draft && terms.length === 0) {
      setProblems(['Assign at least one course to a term']);
      return;
    }
    setSaving(true);
    setProblems([]);
    try {
      const saved = draft
        ? await updateGraduationPlan(draft._id, terms)
        : await createGraduationPlan(studentId.trim(), terms);
      notify.success(draft ? 'Graduation plan updated' : 'Graduation plan created as a draft');
      setDraft(saved);
    } catch (error) {
      const message = friendlyError(error);
      setProblems(splitProblems(message));
      notify.error(message);
    } finally {
      setSaving(false);
    }
  };

  const courseColumns = [
    { key: 'code', header: 'Course', width: 110 },
    { key: 'name', header: 'Name' },
    { key: 'creditHours', header: 'Credit hours', align: 'right', width: 110 },
    {
      key: 'prerequisites',
      header: 'Prerequisites',
      render: (course) => (course.prerequisites?.length ? course.prerequisites.join(', ') : '-'),
    },
    {
      key: 'offeringSeasons',
      header: 'Offered in',
      render: (course) => (course.offeringSeasons ?? []).join(', '),
    },
    {
      key: 'status',
      header: 'Status',
      render: (course) => (
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
          <StatusChip status={course.status} />
          {course.code === covered?.code && (
            <StatusChip status="approved" label="Exit exam approved" />
          )}
        </Stack>
      ),
    },
    {
      key: 'term',
      header: 'Term',
      width: 170,
      render: (course) => (
        <TextField
          select
          size="small"
          fullWidth
          value={choices[course.code] ?? ''}
          onChange={(event) => chooseSeason(course.code, event.target.value)}
          slotProps={{
            htmlInput: { 'aria-label': `Term for ${course.code}` },
            select: { displayEmpty: true },
          }}
        >
          <MenuItem value="">
            {course.code === covered?.code ? 'Covered by exit exam' : 'Not assigned'}
          </MenuItem>
          {SEASONS.filter((season) => course.offeringSeasons?.includes(season)).map((season) => (
            <MenuItem key={season} value={season}>
              {season}
            </MenuItem>
          ))}
        </TextField>
      ),
    },
  ];

  const planColumns = [
    { key: 'order', header: 'Term', width: 90, render: (row) => `Term ${row.order}` },
    { key: 'season', header: 'Season' },
    { key: 'courses', header: 'Courses', render: (row) => row.courseCodes.join(', ') },
    { key: 'creditHours', header: 'Credit hours', align: 'right' },
  ];

  const assignedCount = remaining.filter((course) => choices[course.code]).length;
  // The course an approved exit exam covers needs no term, so it is not counted as left to assign.
  const needTermCount = remaining.length - (covered ? 1 : 0);
  const updating = Boolean(draft);

  return (
    <PageContainer>
      <PageHeader
        title={updating ? 'Update graduation plan' : 'New graduation plan'}
        description={
          updating
            ? 'Change the term of any course and save. The plan stays a draft that only you can see.'
            : 'Choose the term of every remaining course of one of your advising students. The plan is saved as a draft that only you can see.'
        }
      />

      <SectionCard
        title="Student"
        description="Enter the student's ID to see the courses that still need a term, and the draft plan you saved for them, if any."
      >
        <form onSubmit={loadCourses} noValidate>
          <Stack spacing={2.5}>
            {loadError && <InlineAlert severity="error">{loadError}</InlineAlert>}
            <TextField
              label="Student ID"
              required
              value={studentId}
              onChange={(event) => changeStudent(event.target.value)}
              error={Boolean(fieldErrors.studentId)}
              helperText={
                fieldErrors.studentId ??
                'For example 64-10001. The student must be assigned to you.'
              }
            />
            <FormActions
              onCancel={() => navigate(HOME)}
              submitLabel="Show remaining courses"
              loading={loading}
            />
          </Stack>
        </form>
      </SectionCard>

      {history?.remainingNote && (
        <InlineAlert severity="warning">{history.remainingNote}</InlineAlert>
      )}
      {history && !history.remainingNote && remaining.length === 0 && (
        <InlineAlert severity="info">
          {history.studentName} has no remaining courses, so there is nothing to plan.
        </InlineAlert>
      )}

      {history && foundEarlier && draft && (
        <InlineAlert severity="info" title="Draft plan found">
          You already saved a draft plan for {history.studentName}
          {formatDate(draft.updatedAt) ? ` (last saved ${formatDate(draft.updatedAt)})` : ''}. Its
          terms are filled in below: change them and save your changes.
        </InlineAlert>
      )}
      {history && staleCodes.length > 0 && (
        <InlineAlert severity="warning" title="Some courses are no longer remaining">
          {staleCodes.join(', ')} {staleCodes.length === 1 ? 'is' : 'are'} in the saved plan but{' '}
          {staleCodes.length === 1 ? 'is' : 'are'} no longer remaining for this student. Save to
          take {staleCodes.length === 1 ? 'it' : 'them'} out of the plan.
        </InlineAlert>
      )}

      {history && remaining.length > 0 && exitExam && covered && (
        <InlineAlert severity="info" title="Approved exit exam">
          {covered.code} ({covered.name}) is a failed course with an approved exit exam, so it can
          stay without a term. Every other remaining course needs one.
          {exitExam.reason ? ` Reason given: ${exitExam.reason}` : ''}
        </InlineAlert>
      )}
      {history && remaining.length > 0 && exitExam && !covered && (
        <InlineAlert severity="warning" title="Approved exit exam does not apply">
          {history.studentName} has an approved exit exam for {exitExam.courseCode}, but it is not a
          failed course that is still remaining, so it replaces nothing: every remaining course
          needs a term.
        </InlineAlert>
      )}

      {history && remaining.length > 0 && (
        <form onSubmit={savePlan} noValidate>
          <Stack spacing={3}>
            <SectionCard
              title="Assign the remaining courses"
              description={`${history.studentName} has ${remaining.length} remaining courses; ${assignedCount} of the ${needTermCount} that need a term are assigned. Each course can only go in a season it is offered in.${exitExam ? '' : ' This student has no approved exit exam.'}`}
            >
              <DataTable
                columns={courseColumns}
                rows={remaining}
                getRowId={(course) => course.code}
                emptyTitle="No remaining courses"
                emptyDescription="There is nothing to plan for this student."
              />
            </SectionCard>

            <SectionCard
              title="Terms"
              description={`The credit hours chosen for each term so far. The server tells you if a term is above the limit.${updating ? ' A draft can be saved unfinished: courses without a term can be assigned later.' : ''}`}
            >
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                {termSummaries.map((term) => (
                  <Box key={term.season} sx={{ flex: 1 }}>
                    <StatCard
                      label={term.season}
                      value={`${term.creditHours} credit hours`}
                      hint={`${term.courseCodes.length} ${term.courseCodes.length === 1 ? 'course' : 'courses'}`}
                    />
                  </Box>
                ))}
              </Stack>
            </SectionCard>

            {problems.length > 0 && (
              <InlineAlert severity="error" title="The plan could not be saved">
                <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                  {problems.map((problem) => (
                    <Typography key={problem} component="li" variant="body2">
                      {problem}
                    </Typography>
                  ))}
                </Box>
              </InlineAlert>
            )}

            <FormActions
              onCancel={() => navigate(HOME)}
              submitLabel={updating ? 'Save changes' : 'Create plan'}
              loading={saving}
            />
          </Stack>
        </form>
      )}

      {draft && (
        <SectionCard
          title="Draft plan"
          description="This is the plan that is saved. Only you can see this draft."
          actions={<StatusChip status={draft.status} />}
        >
          <Stack spacing={2}>
            <DetailsList
              columns={3}
              items={[
                { label: 'Terms', value: draft.terms.length },
                {
                  label: 'Courses',
                  value: draft.terms.reduce((sum, term) => sum + term.courseCodes.length, 0),
                },
                {
                  label: 'Credit hours',
                  value: draft.terms.reduce((sum, term) => sum + term.creditHours, 0),
                },
              ]}
            />
            <DataTable
              columns={planColumns}
              rows={draft.terms}
              getRowId={(row) => row.order}
              emptyTitle="No terms in this plan yet"
              emptyDescription="Assign courses above and save your changes."
            />
          </Stack>
        </SectionCard>
      )}
    </PageContainer>
  );
}
