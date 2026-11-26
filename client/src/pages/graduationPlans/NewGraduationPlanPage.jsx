import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import dayjs from 'dayjs';
import { friendlyError } from '../../utils/friendlyError';
import { GRADUATION_PLAN_STATUS } from '../../utils/constants';
import { latestRejection } from '../../utils/planRejection';
import { getAcademicHistory } from '../../api/academicHistory';
import DeleteDraftButton from './DeleteDraftButton';
import {
  createGraduationPlan,
  getApprovedExitExam,
  getDraftGraduationPlan,
  getPlanTerms,
  getRejectedExitExam,
  submitGraduationPlan,
  updateGraduationPlan,
} from '../../api/graduationPlans';
import {
  ConfirmDialog,
  DataTable,
  DetailsList,
  EmptyState,
  ErrorState,
  FormActions,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatusChip,
  useNotify,
} from '../../ui';

// Cancel leaves the page for Home: it is the one page that always makes sense, whatever the advisor was doing.
const HOME = '/';

// The choice of the course an approved exit exam covers: it needs no term, so it is never sent to the server.
const EXIT_EXAM_CHOICE = 'exit-exam';

// The saved draft is linked to the student's approved exit exam (the advisor marked its course as covered).
const isCoveredByExitExam = (draft, exitExam) =>
  Boolean(draft?.exitExamRequest && exitExam) &&
  String(draft.exitExamRequest) === String(exitExam._id);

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

// The season the student is in now, read from the first term ahead: this year's Summer comes first only in Spring,
// a Spring comes first only in Winter, and a Winter comes first after a Summer.
const currentSeasonOf = (plannedTerms, semester) => {
  const first = plannedTerms[0];
  if (!first) return null;
  if (first.season === 'Summer' && first.semester === semester) return 'Spring';
  return first.season === 'Spring' ? 'Winter' : 'Summer';
};

// The choices a saved draft holds (course code -> term key), only for courses that are still remaining and terms
// that are still ahead of the student.
function choicesFromDraft(draft, remainingCourses, plannedTerms, exitExam) {
  const codes = new Set(remainingCourses.map((course) => course.code));
  const keys = new Set(plannedTerms.map(termKey));
  const choices = {};
  for (const term of draft?.terms ?? []) {
    if (!keys.has(termKey(term))) continue;
    for (const code of term.courseCodes ?? []) {
      if (codes.has(code)) choices[code] = termKey(term);
    }
  }
  // A draft linked to the student's approved exit exam had its course marked as covered.
  if (isCoveredByExitExam(draft, exitExam)) {
    const covered = remainingCourses.find(
      (course) => course.code.toLowerCase() === exitExam.courseCode.toLowerCase(),
    );
    if (covered) choices[covered.code] = EXIT_EXAM_CHOICE;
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
  // Opened from the advising student page, the student is in the URL (?studentId=64-10001): the Student ID step is
  // skipped and that student is loaded at once. Without it, the advisor types the ID as before (?student= only fills it in).
  const urlStudentId = searchParams.get('studentId')?.trim() || null;
  const [studentId, setStudentId] = useState(urlStudentId ?? searchParams.get('student') ?? '');
  const [fieldErrors, setFieldErrors] = useState({});
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(Boolean(urlStudentId)); // a student in the URL is loaded at once
  // { studentName, currentSemester, remainingCourses, remainingNote, exitExam, plannedTerms }
  const [history, setHistory] = useState(null);
  const [choices, setChoices] = useState({}); // course code -> term key ('' = not assigned)
  const [problems, setProblems] = useState([]);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(null); // the saved draft plan: found when the student was loaded, or just saved
  const [foundEarlier, setFoundEarlier] = useState(false); // the draft was already saved before this visit
  const [editing, setEditing] = useState(false); // a saved draft is open for changes (its assign panel is shown)
  // REQ-107: submitting the saved draft.
  const [confirmingSubmit, setConfirmingSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // A new student ID starts over: the courses shown belong to the student that was loaded.
  const changeStudent = (value) => {
    latestRequest.current += 1; // an answer for the previous student is not wanted any more
    setLoading(false);
    setStudentId(value);
    setHistory(null);
    setChoices({});
    setDraft(null);
    setFoundEarlier(false);
    setEditing(false);
    setProblems([]);
    setSubmitError('');
    setLoadError('');
    setFieldErrors({});
  };

  // REQ-105: the draft was deleted, so the same student opens again in new-plan mode with nothing chosen.
  const backToNewPlan = () => {
    setEditing(false);
    setDraft(null);
    setFoundEarlier(false);
    setChoices({});
    setProblems([]);
    setSubmitError('');
  };

  // Step 1: the student's remaining courses (REQ-054), remaining terms with their limits, the approved exit exam and
  // the draft this advisor saved earlier, if any.
  // fetchStudent only sets state in the callbacks of the requests (once the answers are back), so the effect below can
  // call it directly.
  // Only the LATEST request may change the page. Without that, an older request that answers late (the page asks twice
  // while it opens in development, or the advisor loads another student) would run `setEditing(false)` after the advisor
  // pressed "Create plan", and the panel would close again: the button would need a second click.
  const latestRequest = useRef(0);
  const fetchStudent = useCallback((ref) => {
    latestRequest.current += 1;
    const mine = latestRequest.current;
    const current = () => mine === latestRequest.current;
    return Promise.all([
      getAcademicHistory(ref),
      getPlanTerms(ref),
      getApprovedExitExam(ref),
      getDraftGraduationPlan(ref),
      getRejectedExitExam(ref),
    ])
      .then(([data, plannedTerms, exitExam, saved, rejectedExitExam]) => {
        if (!current()) return;
        const remainingCourses = data.remainingCourses ?? [];
        setHistory({
          studentName: data.student?.fullName ?? ref,
          currentSemester: data.student?.currentSemester ?? null,
          remainingCourses,
          remainingNote: data.remainingNote ?? null,
          exitExam,
          rejectedExitExam: rejectedExitExam ?? null,
          plannedTerms: plannedTerms ?? [],
        });
        setChoices(choicesFromDraft(saved, remainingCourses, plannedTerms ?? [], exitExam));
        setDraft(saved);
        setFoundEarlier(Boolean(saved));
        setEditing(false);
        setProblems([]);
        setSubmitError('');
        setLoadError('');
      })
      .catch((error) => {
        if (!current()) return;
        setHistory(null);
        setDraft(null);
        setLoadError(friendlyError(error));
      })
      .finally(() => {
        if (current()) setLoading(false);
      });
  }, []);

  // Clears what was shown, then loads the student (the Student ID step, and Retry).
  const loadStudent = (value) => {
    const ref = value.trim();
    if (!ref) {
      setFieldErrors({ studentId: 'Enter the ID of the student to plan for' });
      return undefined;
    }
    setLoading(true);
    setLoadError('');
    setFieldErrors({});
    setEditing(false);
    setDraft(null);
    setFoundEarlier(false);
    setProblems([]);
    setSubmitError('');
    return fetchStudent(ref);
  };

  // The "Go to graduation plan" button of the Student ID step.
  const loadCourses = (event) => {
    event.preventDefault();
    return loadStudent(studentId);
  };

  // With the student in the URL there is no Student ID step: load that student as if the ID had been typed and
  // "Go to graduation plan" pressed.
  // `loading` starts true in that case, so nothing needs resetting before the answers arrive.
  useEffect(() => {
    if (urlStudentId) fetchStudent(urlStudentId);
  }, [urlStudentId, fetchStudent]);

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
    setSubmitError(''); // the refusal was about the choices before this change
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

  // What is on the screen: every term that holds a course (the full list, never only the changes), and whether the
  // course of the approved exit exam is marked "Covered by exit exam".
  const screenTerms = () =>
    termSummaries
      .filter((term) => term.courseCodes.length > 0)
      .map(({ season, semester, courseCodes }) => ({ season, semester, courseCodes }));
  const screenCoveredByExitExam = () =>
    Boolean(covered && choices[covered.code] === EXIT_EXAM_CHOICE);

  // Step 2: create the plan, or save the changes of the draft. Empty terms are not sent.
  const savePlan = async (event) => {
    event.preventDefault();
    const terms = screenTerms();
    // An empty plan can be saved as a draft: the courses may be assigned later.
    const coveredByExitExam = screenCoveredByExitExam();
    setSaving(true);
    setProblems([]);
    try {
      if (draft) {
        const { plan, changed } = await updateGraduationPlan(draft._id, terms, coveredByExitExam);
        if (changed) {
          notify.success('Graduation plan updated');
          setDraft(plan);
          setEditing(false);
        } else {
          notify.info('Nothing to update: the plan already has these courses in these terms');
        }
      } else {
        const created = await createGraduationPlan(studentId.trim(), terms, coveredByExitExam);
        notify.success('Graduation plan created as a draft');
        setDraft(created);
        setEditing(false);
      }
    } catch (error) {
      const message = friendlyError(error);
      setProblems(splitProblems(message));
      notify.error(message);
    } finally {
      setSaving(false);
    }
  };

  // REQ-107: submits the plan on the screen, with or without a saved draft (nothing is saved first). The server decides
  // whether it can be submitted. On success the page shows the submitted plan (read-only) in place of the draft; on an
  // error the page stays as it is and shows the server's message.
  const submitPlan = async () => {
    setSubmitting(true);
    setSubmitError('');
    try {
      const submitted = await submitGraduationPlan(
        studentId.trim(),
        screenTerms(),
        screenCoveredByExitExam(),
      );
      notify.success('Graduation plan submitted. It now waits for the Coordinator.');
      setConfirmingSubmit(false);
      setDraft(submitted);
      setFoundEarlier(false);
      setEditing(false);
      setProblems([]);
    } catch (error) {
      setSubmitError(friendlyError(error));
      setConfirmingSubmit(false);
    } finally {
      setSubmitting(false);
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
        <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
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
          <MenuItem value="">Not assigned</MenuItem>
          {/* The course an approved exit exam covers can also be marked as covered: it stays without a term. */}
          {course.code === covered?.code && (
            <MenuItem value={EXIT_EXAM_CHOICE}>Covered by exit exam</MenuItem>
          )}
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

  const assignedCount = remaining.filter(
    (course) => choices[course.code] && choices[course.code] !== EXIT_EXAM_CHOICE,
  ).length;
  // The course an approved exit exam covers needs no term, so it is not counted as left to assign.
  const needTermCount = remaining.length - (covered ? 1 : 0);
  // A submitted plan is shown read-only: it cannot be changed, deleted or submitted again.
  // An accepted plan (of any advisor) closes the student: no plan can be created or submitted for them, so the page only
  // shows that plan, with no Create, Save, Submit, Update or Delete button.
  const isSubmitted = draft?.status === GRADUATION_PLAN_STATUS.SUBMITTED;
  const isAccepted = draft?.status === GRADUATION_PLAN_STATUS.ACCEPTED;
  // Another advisor's plan was accepted while this advisor has a draft or a submitted plan of their own: it is shown
  // read-only, with a line that the student already has an accepted plan, and no button.
  const acceptedElsewhere = Boolean(draft?.acceptedElsewhere);
  const isClosed = isSubmitted || isAccepted || acceptedElsewhere;
  const updating = Boolean(draft) && !isClosed;
  const rejection = updating ? latestRejection(draft) : null;
  const canPlan = Boolean(history) && remaining.length > 0 && plannedTerms.length > 0;

  // The assign panel opens only after "Create plan" (a new plan) or "Update plan" (a saved draft) is pressed. Then the
  // same button reads "Save changes" and saves: it creates the plan, or updates the draft.
  const showPanel = editing;
  let mainLabel = 'Save changes';
  if (!editing) mainLabel = draft ? 'Update plan' : 'Create plan';
  else if (!draft) mainLabel = 'Save as draft';

  // Closes the panel without saving: the choices go back to what was saved (nothing chosen for a new plan).
  const cancelEditing = () => {
    setChoices(draft ? choicesFromDraft(draft, remaining, plannedTerms, exitExam) : {});
    setProblems([]);
    setSubmitError('');
    setEditing(false);
  };

  return (
    <PageContainer>
      <PageHeader
        title={
          isAccepted
            ? 'Accepted graduation plan'
            : isSubmitted
              ? 'Submitted graduation plan'
              : acceptedElsewhere
                ? 'Draft graduation plan'
                : updating
                  ? 'Update graduation plan'
                  : 'New graduation plan'
        }
        description={
          isAccepted
            ? 'A graduation plan was accepted for this student, so no plan can be created or submitted.'
            : isSubmitted
              ? acceptedElsewhere
                ? 'This plan was submitted, but another plan was accepted for this student, so it can no longer be decided or changed.'
                : "This plan was submitted. It waits for the Coordinator's decision and can no longer be changed."
              : acceptedElsewhere
                ? 'This is your saved draft. Only you can see it.'
                : updating
                  ? 'Change the term of any course and save. The plan stays a draft that only you can see.'
                  : 'Choose the term of every remaining course of an advising student. The plan is saved as a draft that only you can see.'
        }
        actions={
          // While the panel is closed, the one button that opens it stays up here. Once it is open, the buttons move
          // into the "Assign the remaining courses" card.
          canPlan &&
          !editing &&
          updating && (
            <Button variant="contained" onClick={() => setEditing(true)}>
              {mainLabel}
            </Button>
          )
        }
      />

      {urlStudentId ? (
        <>
          {loading && <LoadingState variant="sections" />}
          {loadError && (
            <ErrorState message={loadError} onRetry={() => loadStudent(urlStudentId)} />
          )}
        </>
      ) : (
        <SectionCard
          title="Student"
          description="Enter the student's ID to see the courses that still need a term, the next 3 terms, and the draft plan you saved for them, if any."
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
      )}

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

      {/* Another advisor's plan was accepted: this advisor keeps seeing their own plan, but can do nothing with it. */}
      {history && acceptedElsewhere && (
        <InlineAlert severity="warning" title="This student already has an accepted plan">
          A graduation plan was already accepted for {history.studentName}
          {isSubmitted ? '.' : ", so you can't take any action on your draft."}
        </InlineAlert>
      )}
      {/* REQ-113: the Coordinator sent the plan back. Only a draft that was rejected shows this, never a new one. */}
      {history && updating && rejection && (
        <InlineAlert severity="warning" title="The Coordinator rejected this plan">
          {formatDate(rejection.at) ? `On ${formatDate(rejection.at)}: ` : ''}
          {rejection.note
            ? `Note from coordinator: "${rejection.note}"`
            : 'No note was given.'}{' '}
          Change the plan, then submit it again.
        </InlineAlert>
      )}
      {/* REQ-113: the plan of this advisor was accepted: the Coordinator's note is shown too. */}
      {history && isAccepted && !draft.hidden && (
        <InlineAlert severity="success" title="The Coordinator accepted this plan">
          {formatDate(draft.decidedAt) ? `On ${formatDate(draft.decidedAt)}: ` : ''}
          {draft.responseNote
            ? `Note from coordinator: "${draft.responseNote}"`
            : 'No note was given.'}
        </InlineAlert>
      )}
      {history && foundEarlier && updating && (
        <InlineAlert severity="info" title="Draft plan found">
          You already saved a draft plan for {history.studentName}
          {formatDate(draft.updatedAt) ? ` (last saved ${formatDate(draft.updatedAt)})` : ''}. Press
          Update plan to change its terms.
        </InlineAlert>
      )}
      {history && staleCodes.length > 0 && !isClosed && (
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
          {exitExam.responseNote ? ` Coordinator's note: "${exitExam.responseNote}"` : ''}
        </InlineAlert>
      )}
      {canPlan && exitExam && !covered && (
        <InlineAlert severity="warning" title="Approved exit exam does not apply">
          {history.studentName} has an approved exit exam for {exitExam.courseCode}, but it is not a
          failed course that is still remaining, so it replaces nothing: every remaining course
          needs a term.
        </InlineAlert>
      )}
      {canPlan && history.rejectedExitExam && !exitExam && (
        <InlineAlert severity="warning" title="Exit exam request rejected">
          The Coordinator rejected the exit exam request for {history.rejectedExitExam.courseCode}.
          {history.rejectedExitExam.responseNote
            ? ` Coordinator's note: "${history.rejectedExitExam.responseNote}"`
            : ''}
        </InlineAlert>
      )}

      {/* The server's reason when the plan was refused (for example the courses not assigned to a term). */}
      {canPlan && submitError && (
        <InlineAlert severity="error" title="The plan could not be submitted">
          {submitError}
        </InlineAlert>
      )}

      {/* No saved plan yet: say so and put the one action in the middle. */}
      {canPlan && !editing && !draft && (
        <EmptyState
          title="No graduation plan yet"
          description={`${history.studentName} has no graduation plan. Create one to choose the term of every remaining course.`}
          action={
            <Button variant="contained" onClick={() => setEditing(true)}>
              {mainLabel}
            </Button>
          }
        />
      )}

      {canPlan && (
        <form onSubmit={savePlan} noValidate>
          <Stack spacing={3}>
            {showPanel && (
              <>
                <SectionCard
                  title="Assign the remaining courses"
                  actions={
                    <Stack direction="row" spacing={1.5}>
                      <Button onClick={cancelEditing} disabled={saving || submitting}>
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        variant="contained"
                        loading={saving}
                        disabled={submitting}
                      >
                        {mainLabel}
                      </Button>
                      {/* Submits what is on the screen, without saving a draft first. */}
                      <Button
                        variant="outlined"
                        disabled={saving || submitting}
                        onClick={() => setConfirmingSubmit(true)}
                      >
                        Submit plan
                      </Button>
                    </Stack>
                  }
                  description={`${history.studentName}${history.currentSemester ? ` is in ${currentSeasonOf(plannedTerms, history.currentSemester) ?? 'semester'} ${history.currentSemester} and` : ''} has ${remaining.length} remaining courses; ${assignedCount} of the ${needTermCount} that need a term are assigned. You can save before every course has a term, and each course can only go in a term of a season it is offered in.${exitExam ? '' : ' This student has no approved exit exam.'}`}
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
                  description="The credit hours chosen for each remaining term, and its limit."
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
              </>
            )}
          </Stack>
        </form>
      )}

      {/* Another advisor's accepted plan is private: the student is closed, but its terms are not shown. */}
      {draft && !draft.hidden && (
        <SectionCard
          title={isAccepted ? 'Accepted plan' : isSubmitted ? 'Submitted plan' : 'Draft plan'}
          description={
            isAccepted
              ? 'This is the plan the Coordinator accepted for this student.'
              : isSubmitted
                ? 'This is the plan you submitted.'
                : 'This is the plan that is saved. Only you can see this draft.'
          }
          actions={
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <StatusChip status={draft.status} />
              {!isClosed && (
                <DeleteDraftButton
                  planId={draft._id}
                  onDeleted={backToNewPlan}
                  disabled={submitting}
                />
              )}
              {/* Only a saved draft that is not open for changes can be submitted. */}
              {!isClosed && !editing && (
                <Button
                  variant="contained"
                  disabled={submitting}
                  onClick={() => setConfirmingSubmit(true)}
                >
                  Submit plan
                </Button>
              )}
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
                  // "2 + 1 exit exam": the courses in terms, plus the course covered by the exit exam.
                  value: `${draft.terms.reduce((sum, term) => sum + term.courseCodes.length, 0)}${
                    isCoveredByExitExam(draft, exitExam) ? ' + 1 exit exam' : ''
                  }`,
                },
                {
                  label: 'Credit hours',
                  value: draft.terms.reduce((sum, term) => sum + term.creditHours, 0),
                },
                // Only when the course was marked as covered: a course left "Not assigned" shows nothing here.
                ...(isCoveredByExitExam(draft, exitExam)
                  ? [
                      {
                        label: 'Exit exam',
                        value: `${exitExam.courseCode} is covered by the approved exit exam`,
                      },
                    ]
                  : []),
              ]}
            />
            <DataTable
              columns={planColumns}
              rows={draft.terms}
              getRowId={(row) => row.order}
              emptyTitle="No terms in this plan yet"
              emptyDescription="Add courses to the terms and save your changes."
            />
          </Stack>
        </SectionCard>
      )}

      <ConfirmDialog
        open={confirmingSubmit}
        title="Submit this plan?"
        description="A submitted plan cannot be changed while it waits for the Coordinator's decision. Are you sure you want to submit it?"
        confirmLabel="Submit plan"
        loading={submitting}
        onConfirm={submitPlan}
        onClose={() => setConfirmingSubmit(false)}
      />
    </PageContainer>
  );
}
