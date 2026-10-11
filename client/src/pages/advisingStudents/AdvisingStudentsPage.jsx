import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import {
  filterAdvisingStudents,
  getAdvisingStudents,
  searchAdvisingStudents,
} from '../../api/advisingStudents';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ADVISING_BLOCKING_STEPS, BLOCKING_STEP_NONE } from '../../utils/constants';
import { Link as RouterLink } from 'react-router-dom'; // new import
// add Button to the existing '@mui/material' import list

const toOptions = (values) => values.map((v) => ({ value: v, label: v }));

// Keep MAJORS and ADVISING_REASONS in sync with server/src/config/constants.js.
const MAJOR_OPTIONS = toOptions(['CS', 'DMET']);
const REASON_OPTIONS = toOptions([
  'Probation',
  'More than two failed courses in a season',
  'Unattended courses',
  'Undeclared major',
  'Transfer',
]);
// Workflow statuses as named in the requirements workbook (REQ-006).
const STATUS_OPTIONS = toOptions([
  'Not Started',
  'Draft',
  'Ready for Student Review',
  'Change Request Pending',
  'Pending Approval',
  'Awaiting Payment Choice',
  'Deferred to Next Installment',
  'Ready to Process',
  'Processed',
  'Reopened',
]);

// 'none' = students with no blocking step; the other values are the steps an advising student can wait on.
const BLOCKING_STEP_OPTIONS = [
  { value: BLOCKING_STEP_NONE, label: 'No blocking step' },
  ...toOptions(ADVISING_BLOCKING_STEPS),
];

const FILTER_KEYS = ['advisor', 'major', 'advisingReason', 'scheduleStatus', 'blockingStep'];
const SEARCH_DEBOUNCE_MS = 500;

// One dropdown filter with an "All" choice
function FilterSelect({ label, value, onChange, options, minWidth = 160 }) {
  return (
    <TextField
      select
      label={label}
      size="small"
      value={value}
      onChange={onChange}
      sx={{ minWidth }}
    >
      <MenuItem value="">
        <em>All</em>
      </MenuItem>
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </TextField>
  );
}

// REQ-050: advisors see every advising student, including those assigned to other advisors.
// REQ-051: search by student ID, full name or GUC email.
// REQ-052: filter by advisor, major, advising reason, schedule status and pending-request type (blocking step); combinable, clearable.
// REQ-053: click a row to open the student's details.
export default function AdvisingStudentsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const myId = user?.id ?? user?._id;

  // Search text and filters live in the URL (?search=...&major=...), so the Back button
  // from a student's details page returns to exactly the same results.
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('search') ?? '';
  const advisor = searchParams.get('advisor') ?? '';
  const major = searchParams.get('major') ?? '';
  const advisingReason = searchParams.get('advisingReason') ?? '';
  const scheduleStatus = searchParams.get('scheduleStatus') ?? '';
  const blockingStep = searchParams.get('blockingStep') ?? '';
  const filtersActive = Boolean(
    advisor || major || advisingReason || scheduleStatus || blockingStep,
  );

  const [students, setStudents] = useState([]);
  const [advisorsInList, setAdvisorsInList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Sets one value in the URL, or removes it when empty. "replace" avoids one history entry per keystroke.
  const updateParam = (name, value) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true },
    );

  const clearFilters = () =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        FILTER_KEYS.forEach((key) => next.delete(key));
        return next;
      },
      { replace: true },
    );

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
      .catch((e) => {
        if (!ignore) setError(getErrorMessage(e));
      });
    return () => {
      ignore = true;
    };
  }, []);

  // Advisor options: yourself first-class, the advisors from the list, and the advisor currently in the URL
  const advisorOptions = useMemo(() => {
    const byId = new Map();
    if (myId) byId.set(myId, `${user?.fullName ?? 'Me'} (me)`);
    advisorsInList.forEach((a) => {
      if (!byId.has(a._id)) byId.set(a._id, a.fullName);
    });
    if (advisor && !byId.has(advisor)) byId.set(advisor, 'Selected advisor');
    return [...byId]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [advisorsInList, myId, user?.fullName, advisor]);

  // Loads the table whenever the search text or a filter changes. The timer avoids
  // issuing a request for every keystroke while still allowing one-character terms.
  useEffect(() => {
    let ignore = false; // protects against an older request finishing after a newer one
    const timer = setTimeout(() => {
      const term = search.trim();
      const hasSearch = term.length > 0;
      const active = Object.fromEntries(
        Object.entries({ advisor, major, advisingReason, scheduleStatus, blockingStep }).filter(
          ([, v]) => v,
        ),
      );
      const hasFilters = Object.keys(active).length > 0;

      let request;
      if (hasSearch && hasFilters) {
        // Both used: keep the students that match the search AND the filters
        request = Promise.all([searchAdvisingStudents(term), filterAdvisingStudents(active)]).then(
          ([found, filtered]) => {
            const ids = new Set(filtered.map((s) => s._id));
            return found.filter((s) => ids.has(s._id));
          },
        );
      } else if (hasFilters) {
        request = filterAdvisingStudents(active);
      } else if (hasSearch) {
        request = searchAdvisingStudents(term);
      } else {
        request = getAdvisingStudents();
      }

      setLoading(true);
      setError('');
      request
        .then((data) => {
          if (!ignore) setStudents(data);
        })
        .catch((e) => {
          if (!ignore) setError(getErrorMessage(e));
        })
        .finally(() => {
          if (!ignore) setLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [search, advisor, major, advisingReason, scheduleStatus, blockingStep]);

  return (
    <>
      <Typography variant="h5" component="h1" gutterBottom>
        Advising Students
      </Typography>

      <TextField
        label="Search by student ID, name or email"
        size="small"
        fullWidth
        value={search}
        onChange={(e) => updateParam('search', e.target.value)}
        sx={{ mb: 2, maxWidth: 480 }}
      />

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mb: 2, alignItems: 'flex-start' }}>
        <FilterSelect
          label="Advisor"
          value={advisor}
          onChange={(e) => updateParam('advisor', e.target.value)}
          options={advisorOptions}
          minWidth={190}
        />
        <FilterSelect
          label="Major"
          value={major}
          onChange={(e) => updateParam('major', e.target.value)}
          options={MAJOR_OPTIONS}
          minWidth={120}
        />
        <FilterSelect
          label="Advising reason"
          value={advisingReason}
          onChange={(e) => updateParam('advisingReason', e.target.value)}
          options={REASON_OPTIONS}
          minWidth={230}
        />
        <FilterSelect
          label="Schedule status"
          value={scheduleStatus}
          onChange={(e) => updateParam('scheduleStatus', e.target.value)}
          options={STATUS_OPTIONS}
          minWidth={210}
        />

        <FilterSelect
          label="Pending request type (blocking step)"
          value={blockingStep}
          onChange={(e) => updateParam('blockingStep', e.target.value)}
          options={BLOCKING_STEP_OPTIONS}
          minWidth={260}
        />

        <Button
          variant="outlined"
          onClick={() => updateParam('advisor', myId ?? '')}
          disabled={!myId}
        >
          Show my assigned students
        </Button>
        <Button onClick={clearFilters} disabled={!filtersActive}>
          Clear filters
        </Button>
      </Box>

      {loading && <CircularProgress />}
      {error && <Alert severity="error">{error}</Alert>}
      {!loading && !error && students.length === 0 && (
        <Alert severity="info">
          {search.trim() || filtersActive
            ? 'No advising students match your search or filters.'
            : 'No advising students found.'}
        </Alert>
      )}

      {!loading && !error && students.length > 0 && (
        <TableContainer component={Paper}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Student ID</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Email</TableCell>
                <TableCell>Major</TableCell>
                <TableCell>Semester</TableCell>
                <TableCell>Advisor</TableCell>
                <TableCell>Advising reasons</TableCell>
                <TableCell>Workflow status</TableCell>
                <TableCell>Blocking step</TableCell>
                <TableCell>Last update</TableCell>
                <TableCell>Academic history</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {students.map((s) => (
                <TableRow
                  key={s._id}
                  hover
                  onClick={() => navigate(`/advising-students/${s._id}`)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>{s.studentId}</TableCell>
                  <TableCell>{s.user?.fullName}</TableCell>
                  <TableCell>{s.user?.email}</TableCell>
                  <TableCell>{s.major ?? '—'}</TableCell>
                  <TableCell>{s.currentSemester}</TableCell>
                  <TableCell>{s.advisor?.fullName ?? 'Unassigned'}</TableCell>
                  <TableCell>
                    {s.advisingReasons?.length ? s.advisingReasons.join(', ') : '—'}
                  </TableCell>
                  <TableCell>{s.workflowStatus}</TableCell>
                  <TableCell>{s.blockingStep ?? '—'}</TableCell>
                  <TableCell>{dayjs(s.lastUpdated).format('YYYY-MM-DD HH:mm')}</TableCell>
                  <TableCell>
                    <Button
                      size="small"
                      component={RouterLink}
                      to={`/academic-history/${s._id}`}
                      onClick={(event) => event.stopPropagation()}
                    >
                      View
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </>
  );
}
