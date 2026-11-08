import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Divider,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Stack,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import {
  addAdvisorSystem,
  assignAdvisor,
  getAdvisorDropdownData,
  lookupAdvisor,
  removeAdvisor,
  removeAdvisorSystem,
} from '../api/advisor';

const getApiMessage = (error, fallback) =>
  error.response?.data?.message || error.message || fallback;

export default function AdvisorManagementPanel() {
  const [students, setStudents] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [selectedStudentEmail, setSelectedStudentEmail] = useState('');
  const [selectedAdvisorEmail, setSelectedAdvisorEmail] = useState('');
  const [addAdvisorEmailInput, setAddAdvisorEmailInput] = useState('');
  const [removeAdvisorEmailInput, setRemoveAdvisorEmailInput] = useState('');
  const [advisorPreview, setAdvisorPreview] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState('');

  const fetchData = async () => {
    try {
      setLoading(true);
      const data = await getAdvisorDropdownData();
      setStudents(data.students || data.data?.students || []);
      setAdvisors(data.advisors || data.data?.advisors || []);
    } catch (error) {
      setFeedback({
        severity: 'error',
        text: getApiMessage(error, 'Unable to load advisor data.'),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const runAction = async (name, action, successText) => {
    setFeedback(null);
    setSubmitting(name);
    try {
      const result = await action();
      setFeedback({ severity: 'success', text: result?.message || successText });
      await fetchData();
      return result;
    } catch (error) {
      setFeedback({
        severity: 'error',
        text: getApiMessage(error, 'The request could not be completed.'),
      });
      return null;
    } finally {
      setSubmitting('');
    }
  };

  const handleSystemAdd = async (event) => {
    event.preventDefault();
    if (!addAdvisorEmailInput.trim()) {
      setFeedback({ severity: 'error', text: 'Enter an advisor GUC email address.' });
      return;
    }
    const result = await runAction(
      'add',
      () => addAdvisorSystem(addAdvisorEmailInput.trim()),
      'Advisor added to the advising system.',
    );
    if (result) {
      setAddAdvisorEmailInput('');
      setAdvisorPreview(null);
    }
  };

  const handleAdvisorLookup = async () => {
    setAdvisorPreview(null);
    if (!addAdvisorEmailInput.trim()) return;
    setSubmitting('lookup');
    try {
      setAdvisorPreview(await lookupAdvisor(addAdvisorEmailInput.trim()));
      setFeedback(null);
    } catch (error) {
      setFeedback({
        severity: 'error',
        text: getApiMessage(error, 'No available advisor was found for that email.'),
      });
    } finally {
      setSubmitting('');
    }
  };

  const handleAssign = async (event) => {
    event.preventDefault();
    if (!selectedStudentEmail || !selectedAdvisorEmail) {
      setFeedback({ severity: 'error', text: 'Select both a student and an active advisor.' });
      return;
    }
    await runAction(
      'assign',
      () => assignAdvisor(selectedStudentEmail, selectedAdvisorEmail),
      'Advisor assignment saved.',
    );
  };

  const handleRemoveStudentAdvisor = async (studentEmail) => {
    await runAction(
      `unassign-${studentEmail}`,
      () => removeAdvisor(studentEmail),
      'Advisor assignment removed. Assignment history was preserved.',
    );
  };

  const handleSystemRemove = async (event) => {
    event.preventDefault();
    if (!removeAdvisorEmailInput.trim()) {
      setFeedback({ severity: 'error', text: 'Enter the advisor GUC email to remove.' });
      return;
    }
    const result = await runAction(
      'remove',
      () => removeAdvisorSystem(removeAdvisorEmailInput.trim()),
      'Advisor removed from the advising system.',
    );
    if (result) setRemoveAdvisorEmailInput('');
  };

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
      <Stack spacing={1} sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1">
          Advisor management
        </Typography>
        <Typography color="text.secondary">
          Add advisors to the system, manage student assignments, and preserve assignment history.
        </Typography>
      </Stack>

      {feedback && (
        <Alert severity={feedback.severity} onClose={() => setFeedback(null)} sx={{ mb: 3 }}>
          {feedback.text}
        </Alert>
      )}

      {loading ? (
        <Stack alignItems="center" sx={{ py: 8 }}>
          <CircularProgress />
          <Typography color="text.secondary" sx={{ mt: 2 }}>
            Loading advisor data...
          </Typography>
        </Stack>
      ) : (
        <Stack spacing={3}>
          <Stack direction={{ xs: 'column', lg: 'row' }} spacing={3} alignItems="stretch">
            <Card component="form" onSubmit={handleSystemAdd} sx={{ flex: 1 }}>
              <CardContent>
                <Typography variant="h6">Add an advisor</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Enter a valid GUC email. The advisor’s full name will be confirmed before adding.
                </Typography>
                <Stack spacing={2}>
                  <TextField
                    label="Advisor GUC email"
                    type="email"
                    placeholder="advisor@guc.edu.eg"
                    value={addAdvisorEmailInput}
                    onChange={(event) => {
                      setAddAdvisorEmailInput(event.target.value);
                      setAdvisorPreview(null);
                    }}
                    onBlur={handleAdvisorLookup}
                    required
                    fullWidth
                  />
                  {advisorPreview && (
                    <Alert severity="info">
                      Advisor found: <strong>{advisorPreview.fullName}</strong> (
                      {advisorPreview.email})
                    </Alert>
                  )}
                  <Button type="submit" variant="contained" disabled={Boolean(submitting)}>
                    {submitting === 'add' ? 'Adding...' : 'Add advisor'}
                  </Button>
                </Stack>
              </CardContent>
            </Card>

            <Card component="form" onSubmit={handleSystemRemove} sx={{ flex: 1 }}>
              <CardContent>
                <Typography variant="h6">Remove an advisor</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  The advisor will be removed from active service while previous assignment history
                  remains available.
                </Typography>
                <Stack spacing={2}>
                  <TextField
                    label="Advisor GUC email"
                    type="email"
                    placeholder="advisor@guc.edu.eg"
                    value={removeAdvisorEmailInput}
                    onChange={(event) => setRemoveAdvisorEmailInput(event.target.value)}
                    required
                    fullWidth
                  />
                  <Button
                    type="submit"
                    color="error"
                    variant="contained"
                    disabled={Boolean(submitting)}
                  >
                    {submitting === 'remove' ? 'Removing...' : 'Remove advisor'}
                  </Button>
                </Stack>
              </CardContent>
            </Card>
          </Stack>

          <Card component="form" onSubmit={handleAssign}>
            <CardContent>
              <Typography variant="h6">Assign or reassign a student</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Reassignment changes the current advisor only. The student’s schedule and previous
                assignment history are preserved.
              </Typography>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={2}
                alignItems={{ md: 'flex-start' }}
              >
                <FormControl fullWidth>
                  <InputLabel id="advising-student-label">Advising student</InputLabel>
                  <Select
                    labelId="advising-student-label"
                    label="Advising student"
                    value={selectedStudentEmail}
                    onChange={(event) => setSelectedStudentEmail(event.target.value)}
                  >
                    <MenuItem value="">Select a student</MenuItem>
                    {students.map((student) => (
                      <MenuItem key={student._id} value={student.email}>
                        {student.fullName} ({student.email})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <FormControl fullWidth>
                  <InputLabel id="active-advisor-label">Active advisor</InputLabel>
                  <Select
                    labelId="active-advisor-label"
                    label="Active advisor"
                    value={selectedAdvisorEmail}
                    onChange={(event) => setSelectedAdvisorEmail(event.target.value)}
                  >
                    <MenuItem value="">Select an advisor</MenuItem>
                    {advisors.map((advisor) => (
                      <MenuItem key={advisor._id} value={advisor.email}>
                        {advisor.fullName} ({advisor.email})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <Button
                  type="submit"
                  variant="contained"
                  sx={{ minWidth: 180, height: 56 }}
                  disabled={Boolean(submitting)}
                >
                  {submitting === 'assign' ? 'Saving...' : 'Save assignment'}
                </Button>
              </Stack>
            </CardContent>
          </Card>

          <Paper variant="outlined">
            <Box sx={{ p: 2 }}>
              <Typography variant="h6">Current assignments</Typography>
              <Typography variant="body2" color="text.secondary">
                Unassigning a student does not delete the assignment history.
              </Typography>
            </Box>
            <Divider />
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Student</TableCell>
                    <TableCell>Email</TableCell>
                    <TableCell>Assigned advisor</TableCell>
                    <TableCell align="right">Action</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {students.map((student) => {
                    const advisor = advisors.find((item) => item._id === student.advisor);
                    const actionKey = `unassign-${student.email}`;
                    return (
                      <TableRow key={student._id} hover>
                        <TableCell>{student.fullName}</TableCell>
                        <TableCell>{student.email}</TableCell>
                        <TableCell>
                          {advisor ? `${advisor.fullName} (${advisor.email})` : 'Unassigned'}
                        </TableCell>
                        <TableCell align="right">
                          {advisor && (
                            <Button
                              color="error"
                              size="small"
                              onClick={() => handleRemoveStudentAdvisor(student.email)}
                              disabled={Boolean(submitting)}
                            >
                              {submitting === actionKey ? 'Removing...' : 'Unassign'}
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!students.length && (
                    <TableRow>
                      <TableCell colSpan={4} align="center">
                        No advising students found.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        </Stack>
      )}
    </Box>
  );
}
