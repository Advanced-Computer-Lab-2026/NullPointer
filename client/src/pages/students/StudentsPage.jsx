import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
  Pagination,
  Paper,
  Stack,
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
import { getStudents } from '../../api/students';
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

const PAGE_SIZE = 20;
const FILTER_KEYS = [
  'studentType',
  'advisor',
  'major',
  'currentSemester',
  'academicStanding',
  'workflowStatus',
  'blockingStep',
  'accountStatus',
];
const SEMESTERS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const show = (value) => (value === null || value === undefined || value === '' ? '—' : value);

// REQ-006: coordinators and administrators see every student with their workflow status.
// REQ-007: search by student ID, full name or GUC email. REQ-008: filter by the dropdowns (incl. blocking step).
// REQ-009: click a row to open the student's details.
export default function StudentsPage() {
  const navigate = useNavigate();

  // Search text, filters and page live in the URL (?q=...&major=...&page=2), so the Back button
  // from a student's details page returns to exactly the same results.
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get('q') ?? '';
  const page = Number(searchParams.get('page')) || 1;
  const filters = Object.fromEntries(FILTER_KEYS.map((key) => [key, searchParams.get(key) ?? '']));
  const requestKey = searchParams.toString();

  const [searchInput, setSearchInput] = useState(q);
  // The result remembers which URL it belongs to, so it is "loading" until the current URL's answer arrives.
  const [result, setResult] = useState({
    key: null,
    items: [],
    meta: { pages: 0, total: 0 },
    error: '',
  });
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

  useEffect(() => {
    let active = true;
    const params = { page: Number(searchParams.get('page')) || 1, limit: PAGE_SIZE };
    ['q', ...FILTER_KEYS].forEach((key) => {
      params[key] = searchParams.get(key) ?? '';
    });
    const key = searchParams.toString();
    getStudents(params)
      .then((res) => {
        if (active) setResult({ key, items: res.items, meta: res.meta, error: '' });
      })
      .catch((e) => {
        if (active) setResult((prev) => ({ ...prev, key, items: [], error: getErrorMessage(e) }));
      });
    return () => {
      active = false;
    };
  }, [searchParams]);

  const loading = result.key !== requestKey;
  const { items, meta } = result;
  const error = advisorError || (loading ? '' : result.error);

  // Sets the given values in the URL (empty values are removed) and goes back to page 1.
  // "replace" avoids one history entry per change.
  const updateParams = (values) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        Object.entries(values).forEach(([key, value]) => {
          if (value) next.set(key, value);
          else next.delete(key);
        });
        next.delete('page');
        return next;
      },
      { replace: true },
    );

  const changeFilter = (name, value) => updateParams({ [name]: value });

  const handleSearch = (event) => {
    event.preventDefault();
    updateParams({ q: searchInput.trim() });
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearchParams({}, { replace: true });
  };

  const handlePage = (_event, value) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value > 1) next.set('page', String(value));
        else next.delete('page');
        return next;
      },
      { replace: true },
    );

  const selects = [
    {
      name: 'studentType',
      label: 'Student type',
      options: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT].map((value) => ({
        value,
        label: ROLE_LABELS[value],
      })),
    },
    {
      name: 'advisor',
      label: 'Advisor',
      options: advisors.map((a) => ({ value: a._id, label: a.fullName })),
    },
    { name: 'major', label: 'Major', options: MAJORS.map((value) => ({ value, label: value })) },
    {
      name: 'currentSemester',
      label: 'Semester',
      options: SEMESTERS.map((value) => ({ value, label: value })),
    },
    {
      name: 'academicStanding',
      label: 'Academic standing',
      options: ACADEMIC_STANDINGS.map((value) => ({ value, label: value })),
    },
    {
      name: 'workflowStatus',
      label: 'Workflow status',
      options: WORKFLOW_STATUSES.map((value) => ({ value, label: value })),
    },
    {
      name: 'blockingStep',
      label: 'Blocking step',
      options: [
        { value: BLOCKING_STEP_NONE, label: 'None' },
        ...BLOCKING_STEPS.map((value) => ({ value, label: value })),
      ],
    },
    {
      name: 'accountStatus',
      label: 'Account status',
      options: [
        { value: ACCOUNT_STATUSES.ACTIVE, label: 'Active' },
        { value: ACCOUNT_STATUSES.INACTIVE, label: 'Inactive' },
      ],
    },
  ];

  return (
    <>
      <Typography variant="h5" component="h1" gutterBottom>
        Students
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {loading ? 'Loading…' : `${meta.total} ${meta.total === 1 ? 'student' : 'students'}`}
      </Typography>

      <Stack
        component="form"
        onSubmit={handleSearch}
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ mb: 2 }}
      >
        <TextField
          size="small"
          label="Search by student ID, name or email"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          sx={{ minWidth: 300 }}
        />
        <Button type="submit" variant="outlined">
          Search
        </Button>
      </Stack>

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mb: 2 }}>
        {selects.map((select) => (
          <TextField
            key={select.name}
            select
            size="small"
            label={select.label}
            value={filters[select.name]}
            onChange={(e) => changeFilter(select.name, e.target.value)}
            sx={{ minWidth: 160 }}
          >
            <MenuItem value="">All</MenuItem>
            {select.options.map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {option.label}
              </MenuItem>
            ))}
          </TextField>
        ))}
        <Button onClick={clearFilters}>Clear filters</Button>
      </Box>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {loading && <CircularProgress sx={{ display: 'block', my: 2 }} />}
      {!loading && !error && items.length === 0 && (
        <Alert severity="info">No students match your search.</Alert>
      )}

      {!loading && items.length > 0 && (
        <TableContainer component={Paper}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Student ID</TableCell>
                <TableCell>Full name</TableCell>
                <TableCell>GUC email</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>Major</TableCell>
                <TableCell>Semester</TableCell>
                <TableCell>Academic standing</TableCell>
                <TableCell>Advisor</TableCell>
                <TableCell>Workflow status</TableCell>
                <TableCell>Blocking step</TableCell>
                <TableCell>Account</TableCell>
                <TableCell>Last updated</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((s) => (
                <TableRow
                  key={s._id}
                  hover
                  onClick={() => navigate(`/students/${s._id}`)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>{show(s.studentId)}</TableCell>
                  <TableCell>{show(s.fullName)}</TableCell>
                  <TableCell>{show(s.email)}</TableCell>
                  <TableCell>{show(ROLE_LABELS[s.studentType])}</TableCell>
                  <TableCell>{show(s.major)}</TableCell>
                  <TableCell>{show(s.currentSemester)}</TableCell>
                  <TableCell>{show(s.academicStanding)}</TableCell>
                  <TableCell>{show(s.advisor?.fullName)}</TableCell>
                  <TableCell>{show(s.workflowStatus)}</TableCell>
                  <TableCell>{show(s.blockingStep)}</TableCell>
                  <TableCell>{s.isActive ? 'Active' : 'Inactive'}</TableCell>
                  <TableCell>
                    {s.lastUpdated ? dayjs(s.lastUpdated).format('YYYY-MM-DD HH:mm') : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {meta.pages > 1 && (
        <Pagination sx={{ mt: 2 }} count={meta.pages} page={page} onChange={handlePage} />
      )}
    </>
  );
}
