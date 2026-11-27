import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Stack } from '@mui/material';
import { getStudents } from '../../api/students';
import {
  DateTimeCell,
  NoWrap,
  StandingChip,
  StudentIdText,
  TwoLines,
  WorkflowCell,
} from '../../components/StudentCells';
import { getErrorMessage } from '../../api/http';
import {
  ACADEMIC_STANDINGS,
  ACCOUNT_STATUSES,
  BLOCKING_STEP_NONE,
  BLOCKING_STEPS,
  MAJORS,
  ROLE_LABELS,
  ROLES,
  WORKFLOW_STATUSES,
} from '../../utils/constants';
import {
  DataTable,
  FilterBar,
  InlineAlert,
  PageContainer,
  PageHeader,
  StatusChip,
  useUrlListState,
} from '../../ui';

const PAGE_SIZE = 20;
const DEFAULTS = {
  q: '',
  studentType: '',
  advisor: '',
  major: '',
  currentSemester: '',
  academicStanding: '',
  workflowStatus: '',
  blockingStep: '',
  accountStatus: '',
};
const SEMESTERS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const show = (value) => (value === null || value === undefined || value === '' ? '—' : value);

// UI revamp: related fields share a column (name over email, program over student type, workflow status over its
// blocking step), so every REQ-006 field fits without scrolling sideways.
const COLUMNS = [
  {
    key: 'student',
    header: 'Student',
    render: (s) => <TwoLines main={show(s.fullName)} sub={s.email} breakSub />,
  },
  { key: 'studentId', header: 'Student ID', render: (s) => <StudentIdText value={s.studentId} /> },
  {
    key: 'program',
    header: 'Program',
    render: (s) => (
      <TwoLines
        main={`${show(s.major)} · sem ${show(s.currentSemester)}`}
        sub={ROLE_LABELS[s.studentType]}
      />
    ),
  },
  {
    key: 'academicStanding',
    header: 'Academic standing',
    render: (s) => <StandingChip status={s.academicStanding} />,
  },
  { key: 'advisor', header: 'Advisor', render: (s) => <NoWrap>{s.advisor?.fullName}</NoWrap> },
  {
    key: 'workflow',
    header: 'Workflow status',
    render: (s) => <WorkflowCell status={s.workflowStatus} blockingStep={s.blockingStep} />,
  },
  {
    key: 'account',
    header: 'Account',
    render: (s) => <StatusChip status={s.isActive ? 'Active' : 'Inactive'} />,
  },
  {
    key: 'lastUpdated',
    header: 'Last updated',
    render: (s) => <DateTimeCell value={s.lastUpdated} />,
  },
];

// REQ-006: coordinators and administrators see every student with their workflow status.
// REQ-007: search by student ID, full name or GUC email. REQ-008: filter by the dropdowns (incl. blocking step).
// REQ-009: click a row to open the student's details. Search, filters and page live in the URL, so the Back button
// from a student's details page returns to exactly the same results.
export default function StudentsPage() {
  const navigate = useNavigate();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(DEFAULTS);
  const [reloadKey, setReloadKey] = useState(0);
  // The result remembers which request it answers, so the table is "loading" until the current answer arrives.
  const [result, setResult] = useState({ key: null, items: [], meta: null, error: '' });
  const [advisors, setAdvisors] = useState([]);
  const [advisorError, setAdvisorError] = useState('');

  // The distinct advisors of the advising students (used for the Advisor dropdown)
  useEffect(() => {
    let active = true;
    getStudents({ studentType: ROLES.ADVISING_STUDENT, limit: 100 })
      .then((res) => {
        if (!active) return;
        const byId = new Map();
        res.items.forEach((s) => {
          if (s.advisor) byId.set(s.advisor._id, s.advisor);
        });
        setAdvisors([...byId.values()]);
      })
      .catch((e) => active && setAdvisorError(getErrorMessage(e)));
    return () => {
      active = false;
    };
  }, []);

  const requestKey = JSON.stringify({
    params: { ...values, q: values.q.trim(), page, limit: PAGE_SIZE },
    reloadKey,
  });

  useEffect(() => {
    let active = true;
    const key = requestKey;
    getStudents(JSON.parse(key).params)
      .then((res) => active && setResult({ key, items: res.items, meta: res.meta, error: '' }))
      .catch(
        (e) =>
          active && setResult((prev) => ({ ...prev, key, items: [], error: getErrorMessage(e) })),
      );
    return () => {
      active = false;
    };
  }, [requestKey]);

  const loading = result.key !== requestKey;
  const { meta } = result;

  const filter = (name, label, options) => ({
    name,
    label,
    value: values[name],
    onChange: (v) => setValue(name, v),
    options,
  });
  const filters = [
    // UI revamp: student type and workflow status stay visible; the rest are under "Filters".
    {
      ...filter(
        'studentType',
        'Student type',
        [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT].map((value) => ({
          value,
          label: ROLE_LABELS[value],
        })),
      ),
      primary: true,
    },
    filter(
      'advisor',
      'Advisor',
      advisors.map((a) => ({ value: a._id, label: a.fullName })),
    ),
    filter('major', 'Major', MAJORS),
    filter('currentSemester', 'Semester', SEMESTERS),
    filter('academicStanding', 'Academic standing', ACADEMIC_STANDINGS),
    { ...filter('workflowStatus', 'Workflow status', WORKFLOW_STATUSES), primary: true },
    filter('blockingStep', 'Blocking step', [
      { value: BLOCKING_STEP_NONE, label: 'None' },
      ...BLOCKING_STEPS,
    ]),
    filter('accountStatus', 'Account status', [
      { value: ACCOUNT_STATUSES.ACTIVE, label: 'Active' },
      { value: ACCOUNT_STATUSES.INACTIVE, label: 'Inactive' },
    ]),
  ];

  let countText;
  if (!loading && meta) countText = `${meta.total} ${meta.total === 1 ? 'student' : 'students'}`;

  return (
    <PageContainer>
      <PageHeader
        count={countText}
        title="Students"
        description="Every student with their workflow status. Open a row to see the student's details."
      />
      {/* One section only, so no numbered section header (UI revamp): the filter row and the table follow the title. */}
      <Stack spacing={2}>
        <FilterBar
          search={{
            value: values.q,
            onChange: (v) => setValue('q', v),
            placeholder: 'Search by student ID, name or email',
          }}
          filters={filters}
          showReset={hasFilters}
          onReset={reset}
        />
        {advisorError && (
          <InlineAlert severity="warning">
            Could not load the advisors for the Advisor filter. {advisorError}
          </InlineAlert>
        )}
        <DataTable
          fill
          dense
          columns={COLUMNS}
          rows={loading ? [] : result.items}
          loading={loading}
          error={loading ? '' : result.error}
          onRetry={() => setReloadKey((k) => k + 1)}
          meta={meta}
          onPageChange={setPage}
          onRowClick={(s) => navigate(`/students/${s._id}`)}
          emptyTitle={hasFilters ? 'No students match your search.' : 'No students yet'}
          emptyDescription={hasFilters ? 'Try another search or clear the filters.' : ''}
        />
      </Stack>
    </PageContainer>
  );
}
