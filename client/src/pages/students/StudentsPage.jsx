import { useEffect, useState } from 'react';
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
const EMPTY_FILTERS = {
  q: '',
  blockingStep: '',
  studentType: '',
  advisor: '',
  major: '',
  currentSemester: '',
  academicStanding: '',
  workflowStatus: '',
  accountStatus: '',
};
const SEMESTERS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const show = (value) => (value === null || value === undefined || value === '' ? '—' : value);

// REQ-006: coordinators and administrators see every student with their workflow status.
// REQ-007: search by student ID, full name or GUC email. REQ-008: filter by the dropdowns (incl. blocking step).
export default function StudentsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ pages: 0, total: 0 });
  const [advisors, setAdvisors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // The distinct advisors of the advising students (used for the Advisor dropdown)
  useEffect(() => {
    let active = true;
    getStudents({ studentType: ROLES.ADVISING_STUDENT, limit: 100 })
      .then((result) => {
        if (!active) return;
        const byId = new Map();
        result.items.forEach((s) => {
          if (s.advisor) byId.set(s.advisor._id, s.advisor);
        });
        setAdvisors([...byId.values()]);
      })
      .catch((e) => active && setError(getErrorMessage(e)));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getStudents({ page, limit: PAGE_SIZE, ...filters })
      .then((result) => {
        if (!active) return;
        setItems(result.items);
        setMeta(result.meta);
        setError('');
      })
      .catch((e) => active && setError(getErrorMessage(e)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [page, filters]);

  const changeFilter = (name, value) => {
    setLoading(true);
    setPage(1);
    setFilters((current) => ({ ...current, [name]: value }));
  };

  const handleSearch = (event) => {
    event.preventDefault();
    setLoading(true);
    setPage(1);
    setFilters((current) => ({ ...current, q: searchInput.trim() }));
  };

  const clearFilters = () => {
    setSearchInput('');
    setLoading(true);
    setPage(1);
    setFilters(EMPTY_FILTERS);
  };

  const handlePage = (_event, value) => {
    setLoading(true);
    setPage(value);
  };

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
        {meta.total} {meta.total === 1 ? 'student' : 'students'}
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
                <TableRow key={s._id}>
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
