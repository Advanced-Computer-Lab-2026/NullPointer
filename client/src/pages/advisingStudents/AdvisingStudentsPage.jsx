import { useEffect, useState } from 'react';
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

// Dropdown options. Keep MAJORS and ADVISING_REASONS in sync with server/src/config/constants.js.
const MAJORS = ['CS', 'DMET'];
const ADVISING_REASONS = [
  'Probation',
  'More than two failed courses in a season',
  'Unattended courses',
  'Undeclared major',
  'Transfer',
];
// Workflow statuses as named in the requirements workbook (REQ-006).
const SCHEDULE_STATUSES = [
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
];

const EMPTY_FILTERS = { advisor: '', major: '', advisingReason: '', scheduleStatus: '' };

// Keeps only the filters that have a value
const activeOnly = (filters) => Object.fromEntries(Object.entries(filters).filter(([, v]) => v));

// REQ-050: advisors see every advising student, including those assigned to other advisors.
// REQ-051: search by student ID, full name or GUC email.
// REQ-052: filter by advisor, major, advising reason and schedule status (combinable, clearable).
export default function AdvisingStudentsPage() {
  const { user } = useAuth();
  const myId = user?.id ?? user?._id;

  const [students, setStudents] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Advisor options: the distinct advisors in the full list, plus yourself
  useEffect(() => {
    getAdvisingStudents()
      .then((all) => {
        const byId = new Map();
        if (myId) byId.set(myId, { _id: myId, fullName: `${user?.fullName} (me)` });
        all.forEach((s) => {
          if (s.advisor && !byId.has(s.advisor._id)) byId.set(s.advisor._id, s.advisor);
        });
        setAdvisors([...byId.values()].sort((a, b) => a.fullName.localeCompare(b.fullName)));
      })
      .catch((e) => setError(getErrorMessage(e)));
  }, [myId, user?.fullName]);

  // Loads the table on first render and whenever the search text or a filter changes.
  useEffect(() => {
    let ignore = false; // protects against an older request finishing after a newer one
    const timer = setTimeout(() => {
      const term = search.trim();
      const active = activeOnly(filters);
      const hasFilters = Object.keys(active).length > 0;

      let request;
      if (term && hasFilters) {
        // Both used: keep the students that match the search AND the filters
        request = Promise.all([searchAdvisingStudents(term), filterAdvisingStudents(active)]).then(
          ([found, filtered]) => {
            const ids = new Set(filtered.map((s) => s._id));
            return found.filter((s) => ids.has(s._id));
          },
        );
      } else if (hasFilters) {
        request = filterAdvisingStudents(active);
      } else if (term) {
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
    }, 300);

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [search, filters]);

  const handleFilter = (name) => (e) => setFilters((prev) => ({ ...prev, [name]: e.target.value }));
  const filtersActive = Object.keys(activeOnly(filters)).length > 0;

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
        onChange={(e) => setSearch(e.target.value)}
        sx={{ mb: 2, maxWidth: 480 }}
      />

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mb: 2, alignItems: 'flex-start' }}>
        <TextField select label="Advisor" size="small" value={filters.advisor} onChange={handleFilter('advisor')} sx={{ minWidth: 180 }}>
          <MenuItem value="">
            <em>All</em>
          </MenuItem>
          {advisors.map((a) => (
            <MenuItem key={a._id} value={a._id}>
              {a.fullName}
            </MenuItem>
          ))}
        </TextField>

        <TextField select label="Major" size="small" value={filters.major} onChange={handleFilter('major')} sx={{ minWidth: 120 }}>
          <MenuItem value="">
            <em>All</em>
          </MenuItem>
          {MAJORS.map((m) => (
            <MenuItem key={m} value={m}>
              {m}
            </MenuItem>
          ))}
        </TextField>

        <TextField select label="Advising reason" size="small" value={filters.advisingReason} onChange={handleFilter('advisingReason')} sx={{ minWidth: 220 }}>
          <MenuItem value="">
            <em>All</em>
          </MenuItem>
          {ADVISING_REASONS.map((r) => (
            <MenuItem key={r} value={r}>
              {r}
            </MenuItem>
          ))}
        </TextField>

        <TextField select label="Schedule status" size="small" value={filters.scheduleStatus} onChange={handleFilter('scheduleStatus')} sx={{ minWidth: 200 }}>
          <MenuItem value="">
            <em>All</em>
          </MenuItem>
          {SCHEDULE_STATUSES.map((s) => (
            <MenuItem key={s} value={s}>
              {s}
            </MenuItem>
          ))}
        </TextField>

        {/* No data for this filter until Sprint 2 (slot-change and removal requests don't exist yet) */}
        <TextField select disabled label="Pending request type" size="small" value="" helperText="Available in a later sprint" sx={{ minWidth: 200 }}>
          <MenuItem value="" disabled>
            None available yet
          </MenuItem>
        </TextField>

        <Button variant="outlined" onClick={() => setFilters((prev) => ({ ...prev, advisor: myId ?? '' }))} disabled={!myId}>
          My assigned students
        </Button>
        <Button onClick={() => setFilters(EMPTY_FILTERS)} disabled={!filtersActive}>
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
                <TableCell>Workflow status</TableCell>
                <TableCell>Blocking step</TableCell>
                <TableCell>Last update</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {students.map((s) => (
                <TableRow key={s._id}>
                  <TableCell>{s.studentId}</TableCell>
                  <TableCell>{s.user?.fullName}</TableCell>
                  <TableCell>{s.user?.email}</TableCell>
                  <TableCell>{s.major ?? '—'}</TableCell>
                  <TableCell>{s.currentSemester}</TableCell>
                  <TableCell>{s.advisor?.fullName ?? 'Unassigned'}</TableCell>
                  <TableCell>{s.workflowStatus}</TableCell>
                  <TableCell>{s.blockingStep ?? '—'}</TableCell>
                  <TableCell>{dayjs(s.lastUpdated).format('YYYY-MM-DD HH:mm')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </>
  );
}