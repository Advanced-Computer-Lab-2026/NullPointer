import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Button, Stack } from '@mui/material';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import {
  filterAdvisingStudents,
  getAdvisingStudents,
  searchAdvisingStudents,
} from '../../api/advisingStudents';
import { getErrorMessage } from '../../api/http';
import {
  DateTimeCell,
  NoWrap,
  StudentIdText,
  TwoLines,
  WorkflowCell,
} from '../../components/StudentCells';
import useAuth from '../../hooks/useAuth';
import {
  ADVISING_BLOCKING_STEPS,
  ADVISING_REASONS,
  ADVISING_WORKFLOW_STATUSES,
  BLOCKING_STEP_NONE,
  MAJORS,
} from '../../utils/constants';
import {
  DataTable,
  FilterBar,
  InlineAlert,
  PageContainer,
  PageHeader,
  useUrlListState,
} from '../../ui';

// 'none' = students with no blocking step; the other values are the steps an advising student can wait on.
const BLOCKING_STEP_OPTIONS = [
  { value: BLOCKING_STEP_NONE, label: 'No blocking step' },
  ...ADVISING_BLOCKING_STEPS,
];

const DEFAULTS = {
  search: '',
  advisor: '',
  major: '',
  advisingReason: '',
  scheduleStatus: '',
  blockingStep: '',
};
const FILTER_KEYS = ['advisor', 'major', 'advisingReason', 'scheduleStatus', 'blockingStep'];

// Picks the right endpoint for the search text and filters. Both used: the students matching the search AND the filters.
function loadStudents(term, filters) {
  const hasSearch = term.length > 0;
  const hasFilters = Object.keys(filters).length > 0;
  if (hasSearch && hasFilters) {
    return Promise.all([searchAdvisingStudents(term), filterAdvisingStudents(filters)]).then(
      ([found, filtered]) => {
        const ids = new Set(filtered.map((s) => s._id));
        return found.filter((s) => ids.has(s._id));
      },
    );
  }
  if (hasFilters) return filterAdvisingStudents(filters);
  if (hasSearch) return searchAdvisingStudents(term);
  return getAdvisingStudents();
}

// UI revamp: the same compact columns as the Students list (name over email, program over advising reasons, workflow
// status over its blocking step), so every REQ-050 field fits without scrolling sideways.
const COLUMNS = [
  {
    key: 'student',
    header: 'Student',
    render: (s) => <TwoLines main={s.user?.fullName ?? '—'} sub={s.user?.email} />,
  },
  { key: 'studentId', header: 'Student ID', render: (s) => <StudentIdText value={s.studentId} /> },
  {
    key: 'program',
    header: 'Program and advising reasons',
    render: (s) => (
      <TwoLines
        main={`${s.major ?? '—'} · sem ${s.currentSemester ?? '—'}`}
        sub={s.advisingReasons?.length ? s.advisingReasons.join(', ') : 'No advising reason'}
        wrapSub
        breakSub
      />
    ),
  },
  {
    key: 'advisor',
    header: 'Advisor',
    render: (s) => <NoWrap>{s.advisor?.fullName ?? 'Unassigned'}</NoWrap>,
  },
  {
    key: 'workflow',
    header: 'Workflow status',
    render: (s) => <WorkflowCell status={s.workflowStatus} blockingStep={s.blockingStep} />,
  },
  {
    key: 'lastUpdated',
    header: 'Last update',
    render: (s) => <DateTimeCell value={s.lastUpdated} />,
  },
  {
    key: 'history',
    header: 'Academic history',
    render: (s) => (
      <Button
        size="small"
        component={RouterLink}
        to={`/academic-history/${s._id}`}
        onClick={(event) => event.stopPropagation()}
      >
        View
      </Button>
    ),
  },
];

// REQ-050: advisors see every advising student, including those assigned to other advisors.
// REQ-051: search by student ID, full name or GUC email.
// REQ-052: filter by advisor, major, advising reason, schedule status and pending-request type (blocking step);
// combinable, clearable. REQ-053: click a row to open the student's details.
// Search and filters live in the URL, so the Back button from a student's details returns to the same results.
export default function AdvisingStudentsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const myId = user?.id ?? user?._id;
  const { values, setValue, reset, hasFilters } = useUrlListState(DEFAULTS);

  const [advisorsInList, setAdvisorsInList] = useState([]);
  const [advisorError, setAdvisorError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  // The result remembers which request it answers, so the table is "loading" until the current answer arrives.
  const [result, setResult] = useState({ key: null, items: [], error: '' });

  // The distinct advisors found in the full list (used for the Advisor dropdown)
  useEffect(() => {
    let ignore = false;
    getAdvisingStudents()
      .then((all) => {
        if (ignore) return;
        const byId = new Map();
        all.forEach((s) => {
          if (s.advisor) byId.set(s.advisor._id, s.advisor);
        });
        setAdvisorsInList([...byId.values()]);
      })
      .catch((e) => !ignore && setAdvisorError(getErrorMessage(e)));
    return () => {
      ignore = true;
    };
  }, []);

  // Advisor options: yourself, the advisors from the list, and the advisor currently in the URL
  const advisorOptions = useMemo(() => {
    const byId = new Map();
    if (myId) byId.set(myId, `${user?.fullName ?? 'Me'} (me)`);
    advisorsInList.forEach((a) => {
      if (!byId.has(a._id)) byId.set(a._id, a.fullName);
    });
    if (values.advisor && !byId.has(values.advisor)) byId.set(values.advisor, 'Selected advisor');
    return [...byId]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [advisorsInList, myId, user?.fullName, values.advisor]);

  const filters = Object.fromEntries(
    FILTER_KEYS.filter((key) => values[key]).map((key) => [key, values[key]]),
  );
  const requestKey = JSON.stringify({ term: values.search.trim(), filters, reloadKey });

  // The search box already waits for the user to stop typing, so every change here loads at once.
  useEffect(() => {
    let ignore = false; // protects against an older request finishing after a newer one
    const key = requestKey;
    const { term, filters: active } = JSON.parse(key);
    loadStudents(term, active)
      .then((items) => !ignore && setResult({ key, items, error: '' }))
      .catch((e) => !ignore && setResult({ key, items: [], error: getErrorMessage(e) }));
    return () => {
      ignore = true;
    };
  }, [requestKey]);

  const loading = result.key !== requestKey;
  const filterFor = (name, label, options) => ({
    name,
    label,
    value: values[name],
    onChange: (v) => setValue(name, v),
    options,
  });

  let countText;
  if (!loading && !result.error) {
    countText = `${result.items.length} ${result.items.length === 1 ? 'student' : 'students'}`;
  }

  return (
    <PageContainer>
      <PageHeader
        count={countText}
        title="Advising students"
        description="Every advising student, including those of other advisors. Select a row to see their details."
      />
      {/* One section only, so no numbered section header (UI revamp): the filter row and the table follow the title. */}
      <Stack spacing={2}>
        <FilterBar
          search={{
            value: values.search,
            onChange: (v) => setValue('search', v),
            placeholder: 'Search by student ID, name or email',
          }}
          filters={[
            filterFor('advisor', 'Advisor', advisorOptions),
            filterFor('major', 'Major', MAJORS),
            filterFor('advisingReason', 'Advising reason', ADVISING_REASONS),
            // UI revamp: schedule status and pending request type stay visible; the rest are under "Filters".
            {
              ...filterFor('scheduleStatus', 'Schedule status', ADVISING_WORKFLOW_STATUSES),
              primary: true,
            },
            {
              ...filterFor('blockingStep', 'Pending request type', BLOCKING_STEP_OPTIONS),
              primary: true,
            },
          ]}
          showReset={hasFilters}
          onReset={reset}
          actions={
            <Button
              variant="outlined"
              color="inherit"
              startIcon={<PersonSearchOutlinedIcon />}
              onClick={() => setValue('advisor', myId ?? '')}
              disabled={!myId || values.advisor === myId}
              sx={{ borderColor: 'divider', height: 34, minHeight: 34 }}
            >
              My students
            </Button>
          }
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
          onRowClick={(s) => navigate(`/advising-students/${s._id}`)}
          emptyTitle={
            hasFilters
              ? 'No advising students match your search or filters.'
              : 'No advising students found.'
          }
          emptyDescription={hasFilters ? 'Try another search or clear the filters.' : ''}
        />
      </Stack>
    </PageContainer>
  );
}