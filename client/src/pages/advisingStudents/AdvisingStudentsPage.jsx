import { useEffect, useState } from 'react';
import {
  Alert,
  CircularProgress,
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
import { getAdvisingStudents, searchAdvisingStudents } from '../../api/advisingStudents';
import { getErrorMessage } from '../../api/http';

// REQ-050: advisors see every advising student, including those assigned to other advisors.
// REQ-051: advisors can search by student ID, full name or GUC email.
export default function AdvisingStudentsPage() {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Runs on first load and whenever the search text changes.
  // The 300ms timer waits until the user stops typing, so we don't call the server on every keystroke.
  useEffect(() => {
    let ignore = false; // protects against an older request finishing after a newer one
    const timer = setTimeout(() => {
      const term = search.trim();
      setLoading(true);
      setError('');
      const request = term ? searchAdvisingStudents(term) : getAdvisingStudents();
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
  }, [search]);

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

      {loading && <CircularProgress />}
      {error && <Alert severity="error">{error}</Alert>}
      {!loading && !error && students.length === 0 && (
        <Alert severity="info">
          {search.trim()
            ? 'No advising students match your search.'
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