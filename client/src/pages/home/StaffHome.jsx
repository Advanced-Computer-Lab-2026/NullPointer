import { Link as RouterLink, useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CreditCardOffOutlinedIcon from '@mui/icons-material/CreditCardOffOutlined';
import UnpublishedOutlinedIcon from '@mui/icons-material/UnpublishedOutlined';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import ChangeCircleOutlinedIcon from '@mui/icons-material/ChangeCircleOutlined';
import EditCalendarOutlinedIcon from '@mui/icons-material/EditCalendarOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import GavelOutlinedIcon from '@mui/icons-material/GavelOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import HourglassEmptyOutlinedIcon from '@mui/icons-material/HourglassEmptyOutlined';
import LibraryBooksOutlinedIcon from '@mui/icons-material/LibraryBooksOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import ViewListOutlinedIcon from '@mui/icons-material/ViewListOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import MoreTimeOutlinedIcon from '@mui/icons-material/MoreTimeOutlined';
import PlaylistAddOutlinedIcon from '@mui/icons-material/PlaylistAddOutlined';
import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import { getDraftSetup } from '../../api/advisingSchedules';
import { getAdvisingStudents } from '../../api/advisingStudents';
import { getCourses } from '../../api/courses';
import { listFinancialRecords } from '../../api/financialRecords';
import { listScheduleActivity } from '../../api/scheduleActivity';
import { getUsers } from '../../api/users';
import { getPendingWorkSummary, listPendingWorkStudents } from '../../api/dashboard';
import { listCancellationRequests } from '../../api/extraHoursReversals';
import { getGraduationReviews } from '../../api/graduationReviews';
import { listOfferings } from '../../api/offerings';
import { listSlotChangeReviews } from '../../api/slotChangeReviews';
import { getStudents } from '../../api/students';
import { getTerms } from '../../api/terms';
import useAuth from '../../hooks/useAuth';
import { DataTable, LoadingState, SectionCard, SectionGrid, StatusChip } from '../../ui';
import { ROLES } from '../../utils/constants';
import { palette } from '../../ui/themeVars';
import { AttentionList, CountdownChip, ListRow } from './HomeParts';
import useHomeData from './useHomeData';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';

// Staff homes (UI revamp, third pass). Each one answers "what needs me today?":
//   header - the profile with three tiles: the numbers this role checks first (a tile links only where a page helps)
//   left   - the role's main work list (rows open the student or request)
//   right  - "Needs your attention": only the things with something to do, each opening the filtered page; under it
//            one piece of context for the role (sixth pass): the advisor's advising progress and deadline, and the
//            Coordinator's and Administrator's recent schedule activity
// Counts that only described the system (students by type, courses in the catalogue, ...) were removed.

const totalOf = (res) =>
  res?.meta?.total ?? res?.items?.length ?? (Array.isArray(res) ? res.length : 0);
const longDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');
const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const viewAll = (to, label = 'View all') => (
  <Button component={RouterLink} to={to} size="small" endIcon={<ArrowForwardIcon />}>
    {label}
  </Button>
);
const studentCell = (name, code) => (
  <Box>
    <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{name ?? '-'}</Typography>
    <Typography
      sx={(t) => ({
        fontFamily: t.typography.fontFamilyMono,
        fontSize: 12,
        color: 'text.secondary',
      })}
    >
      {code}
    </Typography>
  </Box>
);

// The term whose dates matter now: the first one that has not ended yet, else the latest.
const currentTerm = (terms = []) => {
  const now = dayjs();
  const sorted = [...terms].sort((a, b) => dayjs(a.teachingStart).diff(dayjs(b.teachingStart)));
  return sorted.find((t) => dayjs(t.teachingEnd).isAfter(now)) ?? sorted.at(-1) ?? null;
};

// Recent schedule activity (Coordinator, Administrator; REQ-123 data): the last three schedules processed or reopened,
// so the home shows work moving and not only what is stuck. A row opens the student.
const loadRecentActivity = () => listScheduleActivity({ page: 1, limit: 3 });

function RecentActivity() {
  const activity = useHomeData(loadRecentActivity);
  const rows = activity.data?.items ?? [];
  return (
    <SectionCard icon={HistoryOutlinedIcon} title="Recent schedule activity" actions={viewAll('/schedule-activity')} flush>
      {activity.loading && <LoadingState variant="list" rows={3} />}
      {activity.error && (
        <Typography color="text.secondary" sx={{ py: 2 }}>
          The schedule activity could not be loaded.
        </Typography>
      )}
      {!activity.loading && !activity.error && rows.length === 0 && (
        <Typography color="text.secondary" sx={{ py: 2 }}>
          No advising schedule was processed or reopened yet.
        </Typography>
      )}
      {rows.map((row) => (
        <ListRow
          key={row.id}
          title={`${row.student?.fullName ?? 'A student'} · ${row.student?.studentId ?? ''}`}
          detail={`By ${row.staffName || 'staff'} · ${dayjs(row.createdAt).format('D MMM, HH:mm')}`}
          trail={<StatusChip status={row.action} />}
          to={row.student?.id ? `/students/${row.student.id}` : undefined}
        />
      ))}
    </SectionCard>
  );
}

// The advisor's students in four stages of advising, from "not started" to "processed". The ten workflow statuses are
// grouped so the bar reads at a glance; "In review" is everything between a finished draft and processing.
const ADVISING_STAGES = [
  { key: 'notStarted', label: 'Not started', statuses: ['Not Started'], tone: 'error' },
  { key: 'drafting', label: 'Drafting', statuses: ['Draft', 'Reopened'], tone: 'warning' },
  { key: 'review', label: 'In review', statuses: null, tone: 'info' },
  { key: 'processed', label: 'Processed', statuses: ['Processed'], tone: 'success' },
];
const stageOf = (status) =>
  ADVISING_STAGES.find((stage) => stage.statuses?.includes(status)) ?? ADVISING_STAGES[2];

// The advising deadline of the term the advisor's students are advised in. Advisors cannot read the terms list, so it
// comes from the draft setup of one of their students (the same call the advising schedule page makes).
function AdvisingDeadline({ studentCode }) {
  const setup = useHomeData(() => getDraftSetup(studentCode));
  const term = setup.data?.term;
  if (!term?.advisingDeadline) return null;
  return (
    <Stack
      direction="row"
      spacing={1.5}
      sx={{
        alignItems: 'center',
        justifyContent: 'space-between',
        py: 1.25,
        borderBottom: 1,
        borderColor: 'divider',
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 600 }}>
          Advising closes · {term.season} {term.academicYear}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {longDate(term.advisingDeadline)}
        </Typography>
      </Box>
      <CountdownChip date={term.advisingDeadline} />
    </Stack>
  );
}

function AdvisingProgress({ students, loading }) {
  const counts = ADVISING_STAGES.map((stage) => ({
    ...stage,
    count: students.filter((s) => stageOf(s.workflowStatus).key === stage.key).length,
  }));
  const total = students.length;
  return (
    <SectionCard icon={EventAvailableOutlinedIcon} title="Your advising this term" flush>
      {students[0]?.studentId && (
        <AdvisingDeadline key={students[0].studentId} studentCode={students[0].studentId} />
      )}
      {loading && <LoadingState variant="list" rows={2} />}
      {!loading && total === 0 && (
        <Typography color="text.secondary" sx={{ py: 2 }}>
          Progress shows here once students are assigned to you.
        </Typography>
      )}
      {!loading && total > 0 && (
        <Box sx={{ py: 1.75 }}>
          {/* One bar split by stage, then the stages with their counts. */}
          <Box
            role="img"
            aria-label={counts.map((c) => `${c.label}: ${c.count}`).join(', ')}
            sx={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', gap: '2px' }}
          >
            {counts
              .filter((c) => c.count > 0)
              .map((c) => (
                <Box
                  key={c.key}
                  sx={(t) => ({ flex: c.count, bgcolor: palette(t)[c.tone]?.main })}
                />
              ))}
          </Box>
          <Box
            sx={{
              mt: 1.5,
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              columnGap: 2,
              rowGap: 1,
            }}
          >
            {counts.map((c) => (
              <Stack key={c.key} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Box
                  sx={(t) => ({
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    flexShrink: 0,
                    bgcolor: palette(t)[c.tone]?.main,
                  })}
                />
                <Typography variant="body2" sx={{ flex: 1 }}>
                  {c.label}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  {c.count}
                </Typography>
              </Stack>
            ))}
          </Box>
        </Box>
      )}
    </SectionCard>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Advisor: the advisor's OWN students whose next step is the advisor's, and the requests waiting for their decision.
const loadAdvising = () => getAdvisingStudents();
const loadPendingSlotChanges = () =>
  listSlotChangeReviews({ status: 'pending', page: 1, limit: 1 }).then(totalOf);
const loadPlanDrafts = () =>
  getGraduationReviews({ status: 'draft', page: 1, limit: 1 })
    .then(totalOf)
    .catch(() => 0);

export function AdvisorHome({ header }) {
  const navigate = useNavigate();
  const { user } = useAuth() ?? {};
  const students = useHomeData(loadAdvising);
  const slotChanges = useHomeData(loadPendingSlotChanges);
  const planDrafts = useHomeData(loadPlanDrafts);
  const myId = String(user?.id ?? user?._id ?? '');
  const mine = (students.data ?? []).filter(
    (s) => String(s.advisor?._id ?? s.advisor?.id ?? s.advisor ?? '') === myId,
  );
  const isMyTurn = (s) => (s.blockingStep ?? '').startsWith('Advisor');
  // The advisor's own students, the ones whose next step is the advisor's first.
  const rows = [...mine].sort((a, b) => Number(isMyTurn(b)) - Number(isMyTurn(a)));
  const processed = mine.filter((s) => s.workflowStatus === 'Processed').length;
  // Tiles: how many students are the advisor's, how many wait on the advisor, and how far advising is.
  const stats = [
    {
      label: 'Your students',
      value: mine.length,
      hint: 'Assigned to you for advising',
      icon: GroupsOutlinedIcon,
      tone: 'info',
      to: '/advising-students',
      loading: students.loading,
      failed: Boolean(students.error),
    },
    {
      label: 'Your turn',
      value: mine.filter(isMyTurn).length,
      hint: 'Drafts to create, finish or update',
      icon: HourglassEmptyOutlinedIcon,
      tone: 'warning',
      loading: students.loading,
      failed: Boolean(students.error),
    },
    {
      label: 'Schedules final',
      value: `${processed} of ${mine.length}`,
      hint: 'Processed advising schedules',
      icon: TaskAltOutlinedIcon,
      tone: 'success',
      loading: students.loading,
      failed: Boolean(students.error),
    },
  ];

  const items = [];
  if (slotChanges.data > 0) {
    items.push({
      key: 'slot-changes',
      icon: ChangeCircleOutlinedIcon,
      title: `${plural(slotChanges.data, 'slot-change request')} to decide`,
      detail: 'Compare the slots and approve or reject',
      to: '/slot-change-reviews?status=pending',
    });
  }
  if (planDrafts.data > 0) {
    items.push({
      key: 'plan-drafts',
      icon: AssignmentReturnOutlinedIcon,
      tone: 'info',
      title: `${plural(planDrafts.data, 'graduation plan draft')} not submitted yet`,
      detail: 'Finish and submit them to the Coordinator',
      to: '/graduation-reviews?status=draft',
    });
  }

  return (
    <>
      {header(stats)}
      <SectionGrid>
        <SectionCard icon={PeopleAltOutlinedIcon}
          title="Your advising students"
          actions={viewAll('/advising-students', 'All advising students')}
          flush
        >
          <DataTable
            dense
            columns={[
              {
                key: 'name',
                header: 'Student',
                render: (s) => studentCell(s.user?.fullName, s.studentId),
              },
              {
                key: 'status',
                header: 'Status',
                render: (s) => <StatusChip status={s.workflowStatus} />,
              },
              {
                key: 'step',
                header: 'Next step',
                render: (s) =>
                  isMyTurn(s) ? (
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Chip size="small" color="warning" label="Your turn" />
                      <span>{capitalize(s.blockingStep.replace(/^Advisor to /, ''))}</span>
                    </Stack>
                  ) : (
                    (s.blockingStep ?? 'Nothing pending')
                  ),
              },
            ]}
            rows={rows}
            getRowId={(s) => s._id}
            loading={students.loading}
            error={students.error ? 'Your advising students could not be loaded.' : undefined}
            onRowClick={(s) => navigate(`/advising-students/${s._id}`)}
            emptyTitle="No advising students yet"
            emptyDescription="Students appear here when the Coordinator assigns them to you."
          />
        </SectionCard>
        <Stack spacing={4}>
          <AttentionList items={items} loading={slotChanges.loading || planDrafts.loading} />
          <AdvisingProgress students={mine} loading={students.loading} />
        </Stack>
      </SectionGrid>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Coordinator: the requests waiting for the Coordinator's decision (REQ-122 data), and the students who are stuck.
const loadSummary = () => getPendingWorkSummary();
const loadStuck = () => listPendingWorkStudents({ page: 1, limit: 8 });
const loadCancellations = () =>
  listCancellationRequests({ page: 1, limit: 1, status: 'pending' }).then(totalOf);
const loadNotStarted = () =>
  getStudents({
    limit: 1,
    studentType: ROLES.ADVISING_STUDENT,
    workflowStatus: 'Not Started',
  }).then(totalOf);

const COORDINATOR_DECISIONS = [
  {
    key: 'exitExam',
    word: 'exit-exam request',
    to: '/exit-exam-reviews?status=pending',
    icon: SchoolOutlinedIcon,
  },
  {
    key: 'mandatoryRemoval',
    word: 'mandatory-course removal',
    to: '/mandatory-removals?status=pending',
    icon: FactCheckOutlinedIcon,
  },
  {
    key: 'graduationPlan',
    word: 'graduation plan',
    to: '/graduation-reviews?status=submitted',
    icon: AssignmentReturnOutlinedIcon,
  },
  {
    key: 'extraHours',
    word: 'extra-hours request',
    to: '/extra-hours-requests?status=pending',
    icon: MoreTimeOutlinedIcon,
  },
  {
    key: 'slotChange',
    word: 'slot-change request',
    to: '/slot-change-reviews?status=pending',
    icon: ChangeCircleOutlinedIcon,
  },
];

export function CoordinatorHome({ header }) {
  const navigate = useNavigate();
  const summary = useHomeData(loadSummary);
  const stuck = useHomeData(loadStuck);
  const cancellations = useHomeData(loadCancellations);
  const notStarted = useHomeData(loadNotStarted);
  const awaiting = (key) =>
    summary.data?.byRequestType?.find((r) => r.key === key)?.awaitingAction ?? 0;

  const items = COORDINATOR_DECISIONS.filter(({ key }) => awaiting(key) > 0).map(
    ({ key, word, to, icon }) => ({
      key,
      icon,
      title: `${plural(awaiting(key), word)} to decide`,
      to,
    }),
  );
  if (cancellations.data > 0) {
    items.push({
      key: 'cancellations',
      icon: AssignmentReturnOutlinedIcon,
      title: `${plural(cancellations.data, 'extra-hours cancellation')} to decide`,
      to: '/extra-hours-refunds?status=pending',
    });
  }
  if (notStarted.data > 0) {
    items.push({
      key: 'not-started',
      icon: EditCalendarOutlinedIcon,
      tone: 'info',
      title: `${plural(notStarted.data, 'advising student')} without a draft`,
      detail: 'Their advisor has not started the schedule',
      to: '/students?studentType=advising_student&workflowStatus=Not%20Started',
    });
  }

  const rows = (stuck.data?.items ?? []).filter((s) => s.blockingStep || s.awaitingAction > 0);
  // Tiles: decisions waiting for the Coordinator, students stuck in their workflow, and how far advising is.
  const decisions =
    COORDINATOR_DECISIONS.reduce((sum, { key }) => sum + awaiting(key), 0) +
    (cancellations.data ?? 0);
  const advising = summary.data?.byStudentType?.find((t) => t.key === ROLES.ADVISING_STUDENT);
  const processed = advising?.statuses?.find((row) => row.status === 'Processed')?.count ?? 0;
  const stats = [
    {
      label: 'Decisions waiting',
      value: decisions,
      hint: 'Requests only you can decide',
      icon: GavelOutlinedIcon,
      tone: 'warning',
      loading: summary.loading || cancellations.loading,
      failed: Boolean(summary.error),
    },
    {
      label: 'Blocked students',
      value: summary.data?.totals?.blocked ?? 0,
      hint: 'Waiting on a step to continue',
      icon: HourglassEmptyOutlinedIcon,
      tone: 'error',
      to: '/pending-work',
      loading: summary.loading,
      failed: Boolean(summary.error),
    },
    {
      label: 'Advising done',
      value: `${processed} of ${advising?.students ?? 0}`,
      hint: 'Advising schedules processed',
      icon: TaskAltOutlinedIcon,
      tone: 'success',
      to: '/students?studentType=advising_student&workflowStatus=Processed',
      loading: summary.loading,
      failed: Boolean(summary.error),
    },
  ];
  return (
    <>
      {header(stats)}
      <SectionGrid>
        <SectionCard icon={HourglassEmptyOutlinedIcon}
          title="Students waiting on someone"
          actions={viewAll('/pending-work', 'Full breakdown')}
          flush
        >
          <DataTable
            dense
            columns={[
              {
                key: 'name',
                header: 'Student',
                render: (s) => studentCell(s.fullName, s.studentId),
              },
              {
                key: 'status',
                header: 'Status',
                render: (s) => <StatusChip status={s.workflowStatus} />,
              },
              {
                key: 'waiting',
                header: 'Waiting on',
                render: (s) =>
                  s.blockingStep ??
                  s.requests
                    ?.filter((r) => r.awaitingAction)
                    .map((r) => r.label)
                    .join(', '),
              },
              {
                key: 'advisor',
                header: 'Advisor',
                render: (s) =>
                  s.advisor?.name ??
                  (s.studentType === ROLES.ADVISING_STUDENT ? 'Unassigned' : '-'),
              },
            ]}
            rows={rows}
            getRowId={(s) => s.id}
            loading={stuck.loading}
            error={stuck.error ? 'The students could not be loaded.' : undefined}
            onRowClick={(s) => navigate(`/students/${s.id}`)}
            emptyTitle="No student is waiting"
            emptyDescription="Students blocked in their workflow or with an open request appear here."
          />
        </SectionCard>
        <Stack spacing={4}>
          <AttentionList
            items={items}
            loading={summary.loading || cancellations.loading || notStarted.loading}
          />
          <RecentActivity />
        </Stack>
      </SectionGrid>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Administrator: the current term (dates, deadlines, offerings) and the decisions waiting for the Administrator.
const loadTerms = () => getTerms();
const loadPendingCancellations = () =>
  listCancellationRequests({ page: 1, limit: 1, status: 'pending' }).then(totalOf);

// The current term's offerings, all pages: how many there are and how many are published (term readiness).
async function loadTermOfferings(termId) {
  let page = 1;
  let all = [];
  for (;;) {
    const { offerings = [], meta } = await listOfferings({ term: termId, page, limit: 100 });
    all = all.concat(offerings);
    if (!meta || page >= (meta.pages ?? 1) || page >= 10) break;
    page += 1;
  }
  return { total: all.length, published: all.filter((o) => o.isPublished).length };
}
const loadFailedPayments = () =>
  listFinancialRecords({ status: 'failed', page: 1, limit: 1 }).then(totalOf);

function CurrentTerm({ term, loading, offerings }) {
  const name = term ? `${term.season} ${term.academicYear}` : '';
  const dates = term
    ? [
        {
          label: 'Teaching',
          value: `${dayjs(term.teachingStart).format('D MMM')} – ${dayjs(term.teachingEnd).format('D MMM YYYY')}`,
          date: term.teachingEnd,
        },
        {
          label: 'Advising closes',
          value: longDate(term.advisingDeadline),
          date: term.advisingDeadline,
        },
        { label: 'Swaps close', value: longDate(term.swapDeadline), date: term.swapDeadline },
      ]
    : [];
  return (
    <SectionCard icon={CalendarMonthOutlinedIcon}
      title={term ? `Current term · ${name}` : 'Current term'}
      actions={viewAll('/terms', 'Academic terms')}
      flush
    >
      {!loading && !term && (
        <Typography color="text.secondary" sx={{ py: 2 }}>
          No academic term yet. Create one on Academic terms to start scheduling.
        </Typography>
      )}
      {dates.map((row) => (
        <ListRow
          key={row.label}
          title={row.label}
          detail={row.value}
          trail={<CountdownChip date={row.date} />}
        />
      ))}
      {term && offerings?.data && (
        // Term readiness: students can only be scheduled into published offerings.
        <ListRow
          title="Offerings published"
          detail={`${offerings.data.published} of ${offerings.data.total} in this term`}
          to={`/offerings/view?term=${term._id}`}
          trail={
            offerings.data.total > 0 && offerings.data.published === offerings.data.total ? (
              <Chip size="small" color="success" label="All published" />
            ) : (
              <Chip
                size="small"
                color="warning"
                label={`${offerings.data.total - offerings.data.published} unpublished`}
              />
            )
          }
        />
      )}
    </SectionCard>
  );
}

const loadUsers = () => getUsers({ page: 1, limit: 1 }).then(totalOf);
const loadInactive = () => getUsers({ page: 1, limit: 1, status: 'inactive' }).then(totalOf);
const loadCourseCount = () => getCourses({ page: 1, limit: 1 }).then(totalOf);

export function AdminHome({ header }) {
  const terms = useHomeData(loadTerms);
  const term = currentTerm(terms.data ?? []);
  // The term is known only after the terms load; the body (which counts the term's offerings) starts then.
  if (terms.loading) {
    return <AdminBody key="loading" header={header} terms={terms} term={null} />;
  }
  return <AdminBody key={term?._id ?? 'none'} header={header} terms={terms} term={term} />;
}

function AdminBody({ header, terms, term }) {
  const cancellations = useHomeData(loadPendingCancellations);
  const users = useHomeData(loadUsers);
  const inactive = useHomeData(loadInactive);
  const courses = useHomeData(loadCourseCount);
  const offerings = useHomeData(() => (term ? loadTermOfferings(term._id) : Promise.resolve(null)));
  const failedPayments = useHomeData(loadFailedPayments);
  const termName = term ? `${term.season} ${term.academicYear}` : 'No term yet';

  // Tiles: is the current term ready (its offerings), the catalogue, and the accounts.
  const stats = [
    {
      label: 'Term offerings',
      value: term ? (offerings.data?.total ?? 0) : '—',
      hint: termName,
      icon: ViewListOutlinedIcon,
      tone: 'info',
      to: term ? `/offerings/view?term=${term._id}` : '/offerings/view',
      loading: terms.loading || offerings.loading,
      failed: Boolean(offerings.error),
    },
    {
      label: 'Courses',
      value: courses.data ?? 0,
      hint: 'In the catalogue',
      icon: LibraryBooksOutlinedIcon,
      tone: 'primary',
      to: '/courses',
      loading: courses.loading,
      failed: Boolean(courses.error),
    },
    {
      label: 'User accounts',
      value: users.data ?? 0,
      hint: inactive.data ? `${inactive.data} deactivated` : 'All active',
      icon: ManageAccountsOutlinedIcon,
      tone: 'secondary',
      to: '/users',
      loading: users.loading || inactive.loading,
      failed: Boolean(users.error),
    },
  ];
  const items = [];
  if (cancellations.data > 0) {
    items.push({
      key: 'cancellations',
      icon: AssignmentReturnOutlinedIcon,
      title: `${plural(cancellations.data, 'extra-hours cancellation')} to decide`,
      detail: 'Approve to refund or remove the charge, or reject with a note',
      to: '/extra-hours-refunds?status=pending',
    });
  }
  if (term && (!term.advisingDeadline || !term.swapDeadline)) {
    items.push({
      key: 'deadlines',
      icon: EventBusyOutlinedIcon,
      title: `Set the deadlines of ${term.season} ${term.academicYear}`,
      detail: 'Advising and swaps cannot close without them',
      to: '/terms',
    });
  }
  const unpublished = offerings.data ? offerings.data.total - offerings.data.published : 0;
  if (term && unpublished > 0) {
    items.push({
      key: 'unpublished',
      icon: UnpublishedOutlinedIcon,
      title: `${plural(unpublished, 'offering')} not published yet`,
      detail: `Students cannot be scheduled into them in ${term.season} ${term.academicYear}`,
      to: `/offerings/view?term=${term._id}`,
    });
  }
  if (failedPayments.data > 0) {
    items.push({
      key: 'failed-payments',
      icon: CreditCardOffOutlinedIcon,
      tone: 'error',
      title: `${plural(failedPayments.data, 'failed payment')} to follow up`,
      detail: 'The student was not charged; open the record to see why',
      to: '/financial-records?status=failed',
    });
  }
  if (!terms.loading && !term) {
    items.push({
      key: 'no-term',
      icon: PlaylistAddOutlinedIcon,
      title: 'Create the first academic term',
      to: '/terms',
    });
  }

  return (
    <>
      {header(stats)}
      <SectionGrid>
        <CurrentTerm term={term} loading={terms.loading} offerings={offerings} />
        <Stack spacing={4}>
          <AttentionList
            items={items}
            loading={
              terms.loading || cancellations.loading || offerings.loading || failedPayments.loading
            }
          />
          <RecentActivity />
        </Stack>
      </SectionGrid>
    </>
  );
}
