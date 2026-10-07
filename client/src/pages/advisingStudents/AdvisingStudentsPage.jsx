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
  Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import { getAdvisingStudents } from '../../api/advisingStudents';
import { getErrorMessage } from '../../api/http';

// REQ-050: advisors see every advising student, including those assigned to other advisors.
export default function AdvisingStudentsPage() {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getAdvisingStudents()
      .then(setStudents)
      .catch((e) => setError(getErrorMessage(e)))
      .finally(() => setLoading(false));
  }, []);

  return (
    <>
      <Typography variant="h5" component="h1" gutterBottom>
        Advising Students
      </Typography>

      {loading && <CircularProgress />}
      {error && <Alert severity="error">{error}</Alert>}
      {!loading && !error && students.length === 0 && (
        <Alert severity="info">No advising students found.</Alert>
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
