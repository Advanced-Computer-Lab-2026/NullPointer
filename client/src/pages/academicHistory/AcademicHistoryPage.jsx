import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import { getAcademicHistory } from '../../api/academicHistory';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES, SITTING_LABELS } from '../../utils/constants';
import HistoryTable from './HistoryTable';
import TranscriptSection from './TranscriptSection';
import MandatoryCandidates from './MandatoryCandidates';

const REMAINING_STATUS = { failed: 'Failed', unattended: 'Unattended', not_taken: 'Not taken yet' };

const completedColumns = [
  { label: 'Code', render: (c) => c.courseCode },
  { label: 'Course', render: (c) => c.courseName },
  { label: 'Credit hours', render: (c) => c.creditHours },
  { label: 'Grade', render: (c) => c.grade ?? '-' },
  { label: 'Taken in', render: (c) => `${c.season} ${c.academicYear}` },
  { label: 'Sitting', render: (c) => SITTING_LABELS[c.sitting] ?? c.sitting },
];
const currentColumns = [
  { label: 'Code', render: (c) => c.courseCode },
  { label: 'Course', render: (c) => c.courseName },
  { label: 'Credit hours', render: (c) => c.creditHours },
  { label: 'Term', render: (c) => `${c.season} ${c.academicYear}` },
];
const remainingColumns = [
  { label: 'Code', render: (c) => c.code },
  { label: 'Course', render: (c) => c.name },
  { label: 'Credit hours', render: (c) => c.creditHours },
  { label: 'Recommended semester', render: (c) => c.recommendedSemester ?? '-' },
  {
    label: 'Prerequisites',
    render: (c) => (c.prerequisites.length ? c.prerequisites.join(', ') : 'None'),
  },
  { label: 'Offered in', render: (c) => c.offeringSeasons.join(', ') },
  { label: 'Status', render: (c) => REMAINING_STATUS[c.status] ?? c.status },
];

function Field({ label, children }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body1" component="div">
        {children ?? '-'}
      </Typography>
    </Box>
  );
}

// Advisors and coordinators look a student up by student ID (an advisor can also arrive from the advising students list).
function StudentLookup({ initial }) {
  const navigate = useNavigate();
  const [value, setValue] = useState(initial ?? '');
  const submit = (e) => {
    e.preventDefault();
    const id = value.trim();
    if (id) navigate(`/academic-history/${encodeURIComponent(id)}`);
  };
  return (
    <Paper component="form" onSubmit={submit} sx={{ p: 2, mb: 2 }}>
      <Stack direction="row" spacing={2}>
        <TextField
          size="small"
          label="Student ID (for example 64-10001)"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          sx={{ minWidth: 280 }}
        />
        <Button type="submit" variant="contained" disabled={!value.trim()}>
          View history
        </Button>
      </Stack>
    </Paper>
  );
}

// REQ-054 / 055 / 056: an advising student sees their own academic history; advisors and coordinators any advising student's.
export default function AcademicHistoryPage() {
  const { ref } = useParams();
  const { user } = useAuth();
  const isStudent = user.role === ROLES.ADVISING_STUDENT;
  const target = isStudent ? 'me' : ref;
  const [tab, setTab] = useState(0);
  const [state, setState] = useState({ key: null, history: null, error: '' });

  useEffect(() => {
    if (!target) return undefined;
    let active = true;
    getAcademicHistory(target)
      .then((history) => active && setState({ key: target, history, error: '' }))
      .catch((e) => active && setState({ key: target, history: null, error: getErrorMessage(e) }));
    return () => {
      active = false;
    };
  }, [target]);

  const isCurrent = Boolean(target) && state.key === target;
  const history = isCurrent ? state.history : null;
  const error = isCurrent ? state.error : '';
  const loading = Boolean(target) && !isCurrent;
  const s = history?.student;

  return (
    <>
      <Typography variant="h5" component="h1" gutterBottom>
        Academic History
      </Typography>
      {!isStudent && <StudentLookup key={ref ?? ''} initial={ref} />}
      {!target && (
        <Alert severity="info">
          Enter an advising student's ID to view their academic history.
        </Alert>
      )}
      {loading && <CircularProgress aria-label="Loading academic history" />}
      {error && <Alert severity="error">{error}</Alert>}

      {history && (
        <>
          <Paper sx={{ p: 2, mb: 2 }}>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
                gap: 2,
              }}
            >
              <Field label="Student">
                {s.fullName} ({s.studentId})
              </Field>
              <Field label="Major">{s.major ?? 'Not declared'}</Field>
              <Field label="Current semester">{s.currentSemester}</Field>
              <Field label="GPA">{s.gpa === null ? '-' : s.gpa.toFixed(2)}</Field>
              <Field label="Completed hours">{s.completedHours}</Field>
              <Field label="Advisor">
                {s.advisor ? `${s.advisor.fullName} (${s.advisor.email})` : 'Not assigned yet'}
              </Field>
            </Box>
          </Paper>

          <Tabs
            value={tab}
            onChange={(_e, value) => setTab(value)}
            sx={{ mb: 2 }}
            variant="scrollable"
          >
            <Tab label={`Completed (${history.completedCourses.length})`} />
            <Tab label={`Current (${history.currentCourses.length})`} />
            <Tab label={`Remaining (${history.remainingCourses.length})`} />
            {!isStudent && <Tab label="Mandatory candidates" />}
          </Tabs>

          {tab === 0 && (
            <HistoryTable
              label="Completed courses"
              columns={completedColumns}
              rows={history.completedCourses}
              rowKey={(c) => c.courseCode}
              emptyText="No completed courses yet."
            />
          )}
          {tab === 1 && (
            <HistoryTable
              label="Current courses"
              columns={currentColumns}
              rows={history.currentCourses}
              rowKey={(c) => c.courseCode}
              emptyText="No courses in progress."
            />
          )}
          {tab === 2 && (
            <>
              {history.remainingNote && (
                <Alert severity="info" sx={{ mb: 1 }}>
                  {history.remainingNote}
                </Alert>
              )}
              <HistoryTable
                label="Remaining courses"
                columns={remainingColumns}
                rows={history.remainingCourses}
                rowKey={(c) => c.code}
                emptyText="No remaining courses."
              />
            </>
          )}
          {tab === 3 && !isStudent && (
            <MandatoryCandidates key={`mandatory-${target}`} target={target} />
          )}
          <TranscriptSection
            key={`transcript-${target}`}
            target={target}
            years={history.attendedYears}
          />
        </>
      )}
    </>
  );
}
