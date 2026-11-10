import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, MenuItem, Stack, TextField, Typography } from '@mui/material';
import dayjs from 'dayjs';
import { friendlyError } from '../../utils/friendlyError';
import { getAcademicHistory } from '../../api/academicHistory';
import DeleteDraftButton from './DeleteDraftButton';
import {
  createGraduationPlan,
  getApprovedExitExam,
  getDraftGraduationPlan,
  getPlanTerms,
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

// Cancel leaves the page for Home: it is the one page that always makes sense, whatever the advisor was doing.
const HOME = '/';

// The server lists every problem in one message ("Cannot save the plan: a; b; c"): show them as a list.
const PROBLEMS_PREFIX = 'Cannot save the plan: ';
const splitProblems = (message) =>
  message.startsWith(PROBLEMS_PREFIX)
    ? message.slice(PROBLEMS_PREFIX.length).split('; ')
    : [message];

const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : null);

// A term is chosen as "Season|semester" (the value of a select); "Winter 9" is how it is shown.
const termKey = (term) => `${term.season}|${term.semester}`;
const termLabel = (term) => `${term.season} ${term.semester}`;

// The choices a saved draft holds (course code -> term key), only for courses that are still remaining and terms
// that are still ahead of the student.
function choicesFromDraft(draft, remainingCourses, plannedTerms) {
  const codes = new Set(remainingCourses.map((course) => course.code));
  const keys = new Set(plannedTerms.map(termKey));
  const choices = {};
  for (const term of draft?.terms ?? []) {
    if (!keys.has(termKey(term))) continue;
    for (const code of term.courseCodes ?? []) {
      if (codes.has(code)) choices[code] = termKey(term);
    }
  }
  return choices;
}

// REQ-103 and REQ-104: an advisor creates, or later updates, the graduation plan of an advising student. The advisor
// puts every remaining course in one of the student's remaining terms (from the semester after the current one up to
// semester 10, with one Summer after each Spring); a course can only go in a term of a season it is offered in. The
// server checks the prerequisite order and each term's credit-hour limit and saves the plan as a draft that only this
// advisor sees. When this advisor already saved a draft for the student, it opens here and can be changed and saved.
export default function NewGraduationPlanPage() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [searchParams] = useSearchParams();
  const [studentId, setStudentId] = useState(searchParams.get('student') ?? '');
  const [fieldErrors, setFieldErrors] = useState({});
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  // { studentName, currentSemester, remainingCourses, remainingNote, exitExam, plannedTerms }
  const [history, setHistory] = useState(null);
  const [choices, setChoices] = useState({}); // course code -> term key ('' = not assigned)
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

  // REQ-105: the draft was deleted, so the same student opens again in new-plan mode with nothing chosen.
  const backToNewPlan = () => {
    setDraft(null);
    setFoundEarlier(false);
    setChoices({});
    setProblems([]);
  };

  // Step 1: the student's remaining courses (REQ-054), remaining terms with their limits, the approved exit exam and
  // the draft this advisor saved earlier, if any.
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
      const [data, plannedTerms, exitExam, saved] = await Promise.all([
        getAcademicHistory(ref),
        getPlanTerms(ref),
        getApprovedExitExam(ref),
        getDraftGraduationPlan(ref),
      ]);
      const remainingCourses = data.remainingCourses ?? [];
      setHistory({
        studentName: data.student?.fullName ?? ref,
        currentSemester: data.student?.currentSemester ?? null,
        remainingCourses,
        remainingNote: data.remainingNote ?? null,
        exitExam,
        plannedTerms: plannedTerms ?? [],
      });
      setChoices(choicesFromDraft(saved, remainingCourses, plannedTerms ?? []));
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
  const plannedTerms = history?.plannedTerms ?? [];
  // An approved exit exam only counts for a FAILED remaining course (the server applies the same rule).
  const exitExam = history?.exitExam ?? null;
  const covered = exitExam
    ? remaining.find(
        (course) =>
          course.code.toLowerCase() === exitExam.courseCode.toLowerCase() &&
          course.status === 'failed',
      )
    : null;
  const chooseTerm = (code, key) => {
    setChoices((current) => ({ ...current, [code]: key }));
    setProblems([]);
  };

  // Courses of the saved draft that are not remaining any more (for example passed since), or that sit in a term that
  // is no longer ahead of the student: saving drops them.
  const remainingCodes = new Set(remaining.map((course) => course.code));
  const plannedKeys = new Set(plannedTerms.map(termKey));
  const staleCodes = (draft?.terms ?? []).flatMap((term) =>
    (term.courseCodes ?? []).filter(
      (code) => !remainingCodes.has(code) || !plannedKeys.has(termKey(term)),
    ),
  );

  // What each remaining term holds so far, from the choices.
  const termSummaries = plannedTerms.map((term) => {
    const courses = remaining.filter((course) => choices[course.code] === termKey(term));
    return {
      ...term,
      courseCodes: courses.map((course) => course.code),
      creditHours: courses.reduce((sum, course) => sum + course.creditHours, 0),
    };
  });

  // Step 2: create the plan, or save the changes of the draft. Empty terms are not sent.
  const savePlan = async (event) => {
    event.preventDefault();
    const terms = termSummaries
      .filter((term) => term.courseCodes.length > 0)
      .map(({ season, semester, courseCodes }) => ({ season, semester, courseCodes }));
    // Creating needs at least one course here. For an update the server decides, because the failed course of an
    // approved exit exam may be the only one without a term. It lists every course that still needs one.
    if (!draft && terms.length === 0) {
      setProblems(['Assign at least one course to a term']);
      return;
    }
    setSaving(true);
    setProblems([]);
    try {
      if (draft) {
        const { plan, changed } = await updateGraduationPlan(draft._id, terms);
        if (changed) {
          notify.success('Graduation plan updated');
          setDraft(plan);
        } else {
          notify.info('Nothing to update: the plan already has these courses in these terms');
        }
      } else {
        const created = await createGraduationPlan(studentId.trim(), terms);
        notify.success('Graduation plan created as a draft');
        setDraft(created);
      }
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
      width: 180,
      render: (course) => (
        <TextField
          select
          size="small"
          fullWidth
          value={choices[course.code] ?? ''}
          onChange={(event) => chooseTerm(course.code, event.target.value)}
          slotProps={{
            htmlInput: { 'aria-label': `Term for ${course.code}` },
            select: { displayEmpty: true },
          }}
        >
          <MenuItem value="">
            {course.code === covered?.code ? 'Covered by exit exam' : 'Not assigned'}
          </MenuItem>
          {/* Only the remaining terms of a season the course is offered in. */}
          {plannedTerms
            .filter((term) => course.offeringSeasons?.includes(term.season))
            .map((term) => (
              <MenuItem key={termKey(term)} value={termKey(term)}>
                {termLabel(term)}
              </MenuItem>
            ))}
        </TextField>
      ),
    },
  ];

  const planColumns = [
    { key: 'order', header: 'Order', width: 90, render: (row) => `Term ${row.order}` },
    {
      key: 'term',
      header: 'Term',
      render: (row) => (row.semester ? termLabel(row) : row.season),
    },
    { key: 'courses', header: 'Courses', render: (row) => row.courseCodes.join(', ') },
    { key: 'creditHours', header: 'Credit hours', align: 'right' },
  ];

  const assignedCount = remaining.filter((course) => choices[course.code]).length;
  // The course an approved exit exam covers needs no term, so it is not counted as left to assign.
  const needTermCount = remaining.length - (covered ? 1 : 0);
  const updating = Boolean(draft);
  const canPlan = Boolean(history) && remaining.length > 0 && plannedTerms.length > 0;

  return (
    <PageContainer>
      <PageHeader
        title={updating ? 'Update graduation plan' : 'New graduation plan'}
        description={
          updating
            ? 'Change the term of any course and save. The plan stays a draft that only you can see.'
            : 'Choose the term of every remaining course of an advising student. The plan is saved as a draft that only you can see.'
        }
      />

      <SectionCard
        title="Student"
        description="Enter the student's ID to see the courses that still need a term, the terms left until semester 10, and the draft plan you saved for them, if any."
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
              helperText={fieldErrors.studentId ?? 'For example 64-10001.'}
            />
            <FormActions
              onCancel={() => navigate(HOME)}
              submitLabel="Go to graduation plan"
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
      {history && remaining.length > 0 && plannedTerms.length === 0 && (
        <InlineAlert severity="warning" title="No term left to plan">
          {history.studentName} is at the end of the program
          {history.currentSemester ? ` (semester ${history.currentSemester})` : ''}, so there is no
          term left to put the remaining courses in.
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
        <InlineAlert severity="warning" title="Some saved courses need a new term">
          {staleCodes.join(', ')} {staleCodes.length === 1 ? 'is' : 'are'} in the saved plan but
          either no longer remaining or in a term that has passed. Choose the terms again and save
          to update the plan.
        </InlineAlert>
      )}

      {canPlan && exitExam && covered && (
        <InlineAlert severity="info" title="Approved exit exam">
          {covered.code} ({covered.name}) is a failed course with an approved exit exam, so it can
          stay without a term. Every other remaining course needs one.
          {exitExam.reason ? ` Reason given: ${exitExam.reason}` : ''}
        </InlineAlert>
      )}
      {canPlan && exitExam && !covered && (
        <InlineAlert severity="warning" title="Approved exit exam does not apply">
          {history.studentName} has an approved exit exam for {exitExam.courseCode}, but it is not a
          failed course that is still remaining, so it replaces nothing: every remaining course
          needs a term.
        </InlineAlert>
      )}

      {canPlan && (
        <form onSubmit={savePlan} noValidate>
          <Stack spacing={3}>
            <SectionCard
              title="Assign the remaining courses"
              description={`${history.studentName}${history.currentSemester ? ` is in semester ${history.currentSemester} and` : ''} has ${remaining.length} remaining courses; ${assignedCount} of the ${needTermCount} that need a term are assigned. You can save before every course has a term, and each course can only go in a term of a season it is offered in.${exitExam ? '' : ' This student has no approved exit exam.'}`}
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
              description="The credit hours chosen for each remaining term, and its limit: the semester's allowance for Winter and Spring, 10 hours for a Summer (12 in the graduation year)."
            >
              <Box
                sx={{
                  display: 'grid',
                  gap: 2,
                  gridTemplateColumns: {
                    xs: '1fr',
                    sm: 'repeat(2, minmax(0, 1fr))',
                    md: 'repeat(3, minmax(0, 1fr))',
                  },
                }}
              >
                {termSummaries.map((term) => (
                  <StatCard
                    key={termKey(term)}
                    label={termLabel(term)}
                    value={`${term.creditHours} of ${term.limit} credit hours`}
                    hint={`${term.courseCodes.length} ${term.courseCodes.length === 1 ? 'course' : 'courses'}${term.creditHours > term.limit ? ' (above the limit)' : ''}`}
                  />
                ))}
              </Box>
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
              submitLabel={updating ? 'Update plan' : 'Create plan'}
              loading={saving}
            />
          </Stack>
        </form>
      )}

      {draft && (
        <SectionCard
          title="Draft plan"
          description="This is the plan that is saved. Only you can see this draft."
          actions={
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <StatusChip status={draft.status} />
              <DeleteDraftButton planId={draft._id} onDeleted={backToNewPlan} />
            </Stack>
          }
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
