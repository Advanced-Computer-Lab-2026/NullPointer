import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  InputAdornment,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import NoteAddOutlinedIcon from '@mui/icons-material/NoteAddOutlined';
import EditCalendarOutlinedIcon from '@mui/icons-material/EditCalendarOutlined';
import PageHeader from '../../components/PageHeader';
import { getDraftSetup, createDraft } from '../../api/advisingSchedules';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';

const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/; // same rule as the server, for example 64-10001
const DATE_TIME = 'D MMM YYYY, HH:mm';

const STATUS_LABELS = {
  draft: 'Draft',
  ready_for_review: 'Ready for Student Review',
  processed: 'Processed',
};

// One submitted preference in plain words, for example "Desired day off: Tuesday".
function describePreference(p) {
  const on = p.day ? ` on ${p.day}` : '';
  switch (p.type) {
    case 'desiredDayOff':
      return `Desired day off: ${p.day}`;
    case 'preferredDay':
      return `Preferred day: ${p.day}`;
    case 'avoidedDay':
      return `Avoid ${p.day}`;
    case 'preferredTimeRange':
      return `Preferred time ${p.startTime}–${p.endTime}${on}`;
    case 'avoidedTimeRange':
      return `Avoid ${p.startTime}–${p.endTime}${on}`;
    case 'preferredGroup': {
      const target = [p.courseCode, p.slotType].filter(Boolean).join(' ');
      return `Preferred group ${p.groupNumber}${target ? ` for ${target}` : ''}`;
    }
    default:
      return p.type;
  }
}

function Detail({ label, value }) {
  return (
    <Box sx={{ minWidth: 140 }}>
      <Typography variant="caption" color="textSecondary">
        {label}
      </Typography>
      <Typography sx={{ fontWeight: 600 }}>{value || '—'}</Typography>
    </Box>
  );
}

function StudentCard({ setup }) {
  const { student, term, isOpen } = setup;
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, mb: 2 }}
      >
        <Box>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
            {student.fullName}
          </Typography>
          <Typography variant="body2" color="textSecondary">
            {student.studentId} · {student.email}
          </Typography>
        </Box>
        {term && (
          <Chip
            label={isOpen ? 'Advising open' : 'Advising closed'}
            color={isOpen ? 'success' : 'default'}
            variant="outlined"
          />
        )}
      </Stack>
      <Stack direction="row" useFlexGap spacing={3} sx={{ flexWrap: 'wrap', rowGap: 2 }}>
        <Detail label="Major" value={student.major} />
        <Detail label="Semester" value={student.currentSemester} />
        <Detail label="Advisor" value={student.advisor?.fullName} />
        <Detail label="Term" value={term ? `${term.season} ${term.academicYear}` : 'None open'} />
        <Detail
          label="Advising deadline"
          value={term ? dayjs(term.advisingDeadline).format(DATE_TIME) : null}
        />
      </Stack>
    </Paper>
  );
}

// REQ-062: the student's submitted preferences are shown while the draft is created.
function PreferencesCard({ preferences, disclaimer }) {
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3 }}>
      <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
        Scheduling preferences
      </Typography>
      {!preferences ? (
        <Typography color="textSecondary" sx={{ mt: 1 }}>
          This student has not submitted preferences. You can still create the draft.
        </Typography>
      ) : (
        <>
          <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
            Highest priority first. Last updated{' '}
            {dayjs(preferences.updatedAt ?? preferences.submittedAt).format(DATE_TIME)}.
          </Typography>
          {preferences.items.length > 0 && (
            <Stack component="ol" spacing={1} sx={{ m: 0, p: 0, listStyle: 'none' }}>
              {preferences.items.map((p) => (
                <Stack
                  component="li"
                  key={p.priority}
                  direction="row"
                  spacing={1.5}
                  sx={{ alignItems: 'center' }}
                >
                  <Chip label={`#${p.priority}`} size="small" color="primary" />
                  <Typography>{describePreference(p)}</Typography>
                </Stack>
              ))}
            </Stack>
          )}
          {preferences.note && (
            <Alert severity="info" variant="outlined" icon={false} sx={{ mt: 2 }}>
              <strong>Student note:</strong> {preferences.note}
            </Alert>
          )}
        </>
      )}
      <Typography variant="caption" color="textSecondary" component="p" sx={{ mt: 2 }}>
        {disclaimer}
      </Typography>
    </Paper>
  );
}

// REQ-062: an Advisor or Coordinator creates an open draft schedule for an advising student.
export default function CreateDraftPage() {
  const { user } = useAuth();
  const [studentId, setStudentId] = useState('');
  const [state, setState] = useState({ loading: false, setup: null, error: '' });
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(false);
  const [createError, setCreateError] = useState('');

  const trimmed = studentId.trim();
  const invalid = trimmed !== '' && !STUDENT_ID_PATTERN.test(trimmed);
  const isAdvisor = user.role === ROLES.ADVISOR;

  async function handleSearch(e) {
    e.preventDefault();
    if (!trimmed || invalid) return;
    setState({ loading: true, setup: null, error: '' });
    setCreated(false);
    setCreateError('');
    try {
      setState({ loading: false, setup: await getDraftSetup(trimmed), error: '' });
    } catch (err) {
      setState({ loading: false, setup: null, error: getErrorMessage(err) });
    }
  }

  async function handleCreate() {
    const { setup } = state;
    setCreating(true);
    setCreateError('');
    try {
      const updated = await createDraft(setup.student.studentId);
      setState((s) => ({ ...s, setup: updated }));
      setCreated(true);
    } catch (err) {
      setCreateError(getErrorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  const { loading, setup, error } = state;
  const schedule = setup?.schedule;
  const canCreate = setup && setup.term && setup.isOpen && !schedule;

  return (
    <Stack spacing={4}>
      <PageHeader
        title="Advising schedules"
        description={
          isAdvisor
            ? 'Create a draft schedule for one of your advising students.'
            : 'Create a draft schedule for any advising student.'
        }
      />

      <Paper
        component="form"
        onSubmit={handleSearch}
        variant="outlined"
        sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3 }}
      >
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ alignItems: 'flex-start' }}
        >
          <TextField
            label="Student ID"
            placeholder="64-10001"
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            error={invalid}
            helperText={invalid ? 'Student IDs look like 64-10001' : 'For example 64-10001'}
            sx={{ width: { xs: '100%', sm: 320 } }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon color="action" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Button
            type="submit"
            variant="contained"
            size="large"
            disabled={!trimmed || invalid || loading}
            sx={{ height: 56, px: 3 }}
          >
            Find student
          </Button>
        </Stack>
      </Paper>

      {loading && (
        <Box sx={{ py: 6, textAlign: 'center' }}>
          <CircularProgress />
        </Box>
      )}

      {error && <Alert severity="warning">{error}</Alert>}

      {!loading && !error && !setup && (
        <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
          <PersonSearchOutlinedIcon sx={{ fontSize: 48, color: 'text.disabled' }} />
          <Typography sx={{ mt: 1 }}>Enter an advising student's ID to start.</Typography>
        </Box>
      )}

      {setup && (
        <>
          <StudentCard setup={setup} />
          <PreferencesCard preferences={setup.preferences} disclaimer={setup.disclaimer} />

          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3 }}>
            <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700, mb: 1.5 }}>
              Draft schedule
            </Typography>
            {created && (
              <Alert severity="success" sx={{ mb: 2 }}>
                Draft created. Continue editing it to add courses and slots.
              </Alert>
            )}
            {createError && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {createError}
              </Alert>
            )}
            {schedule ? (
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Chip label={STATUS_LABELS[schedule.status] ?? schedule.status} color="primary" />
                <Typography color="textSecondary">
                  {schedule.entryCount} assigned {schedule.entryCount === 1 ? 'slot' : 'slots'} ·
                  created {dayjs(schedule.createdAt).format(DATE_TIME)}
                </Typography>
                {/* REQ-074: continue editing the saved draft */}
                <Button
                  component={RouterLink}
                  to={`/advising-schedules/${setup.student.studentId}/draft`}
                  variant="contained"
                  startIcon={<EditCalendarOutlinedIcon />}
                  sx={{ ml: { sm: 'auto' } }}
                >
                  {schedule.status === 'draft' ? 'Continue editing' : 'Open schedule'}
                </Button>
              </Stack>
            ) : (
              <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
                <Typography color="textSecondary">
                  {!setup.term
                    ? 'No term is open for advising, so a draft cannot be created.'
                    : setup.isOpen
                      ? `No schedule yet for ${setup.term.season} ${setup.term.academicYear}.`
                      : 'The advising deadline has passed, so a draft can no longer be created.'}
                </Typography>
                <Button
                  variant="contained"
                  startIcon={
                    creating ? (
                      <CircularProgress size={18} color="inherit" />
                    ) : (
                      <NoteAddOutlinedIcon />
                    )
                  }
                  onClick={handleCreate}
                  disabled={!canCreate || creating}
                >
                  Create draft
                </Button>
              </Stack>
            )}
          </Paper>
        </>
      )}
    </Stack>
  );
}
