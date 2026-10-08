import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Typography,
} from '@mui/material';
import { getSwapDestinations, getSwapTerms } from '../../api/swapDestinations';
import { getErrorMessage } from '../../api/http';
import WeeklySchedule from '../../components/WeeklySchedule';
import { SLOT_TYPE_LABELS } from '../../utils/constants';

// Builds the error text: the server message plus any field-level details it returned.
function describeError(error) {
  const details = error?.response?.data?.details;
  const extra = Array.isArray(details) ? details.map((d) => d?.message).filter(Boolean) : [];
  return [getErrorMessage(error), ...extra].join(' ');
}

// Formats a term as "YYYY/YYYY Season".
function termLabel(term) {
  return `${term.academicYear} ${term.season}`;
}

// Maps API sessions to the shape WeeklySchedule expects.
function toScheduleSessions(sessions) {
  return (sessions ?? []).map((s) => ({
    key: `${s.slotId}${s.week ?? ''}`,
    day: s.day,
    startTime: s.startTime,
    endTime: s.endTime,
    title: s.courseCode,
    subtitle: `${SLOT_TYPE_LABELS[s.slotType] ?? s.slotType} - ${s.room}`,
    week: s.week ?? undefined,
  }));
}

// Shows one group's heading, major, semester, optional course chips and its weekly schedule.
function GroupSchedule({ group, showCourses = false }) {
  const headingId = `group-${group.templateId}-heading`;
  return (
    <Paper component="section" aria-labelledby={headingId} variant="outlined" sx={{ p: 2 }}>
      <Typography id={headingId} variant="h6" component="h3">
        Group {group.groupNumber}
      </Typography>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        Major: {group.major} | Semester: {group.semester}
      </Typography>
      {showCourses && (
        <Stack
          component="ul"
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ flexWrap: 'wrap', listStyle: 'none', p: 0, m: 0, mb: 2 }}
          aria-label="Your courses"
        >
          {(group.courseCodes ?? []).map((code) => (
            <Box component="li" key={code}>
              <Chip label={code} size="small" />
            </Box>
          ))}
        </Stack>
      )}
      <WeeklySchedule sessions={toScheduleSessions(group.sessions)} />
    </Paper>
  );
}

// REQ-034: a normal student views the groups of the same term with exactly the same courses.
export default function SwapDestinationsPage() {
  const [termsVersion, setTermsVersion] = useState(0);
  const [termsResult, setTermsResult] = useState({ version: -1, terms: [], error: '' });
  const [termChoice, setTermChoice] = useState('');
  const [destVersion, setDestVersion] = useState(0);
  const [destResult, setDestResult] = useState({ key: '', data: null, error: '' });

  // Loads the student's terms; a stale response is ignored after cleanup.
  useEffect(() => {
    let active = true;
    getSwapTerms()
      .then((terms) => {
        if (active) setTermsResult({ version: termsVersion, terms: terms ?? [], error: '' });
      })
      .catch((e) => {
        if (active) setTermsResult({ version: termsVersion, terms: [], error: describeError(e) });
      });
    return () => {
      active = false;
    };
  }, [termsVersion]);

  // Loading and the selected term are derived during render (no setState in effects).
  const termsLoading = termsResult.version !== termsVersion;
  const terms = termsLoading ? [] : termsResult.terms;
  const selectedTerm = terms.find((t) => t._id === termChoice)?._id ?? terms[0]?._id ?? '';
  const destKey = selectedTerm ? `${selectedTerm}|${destVersion}` : '';

  // Loads the current group and destinations for the selected term; ignores stale responses.
  useEffect(() => {
    if (!selectedTerm) return undefined;
    let active = true;
    const key = `${selectedTerm}|${destVersion}`;
    getSwapDestinations(selectedTerm)
      .then((data) => {
        if (active) setDestResult({ key, data, error: '' });
      })
      .catch((e) => {
        if (active) setDestResult({ key, data: null, error: describeError(e) });
      });
    return () => {
      active = false;
    };
  }, [selectedTerm, destVersion]);

  const destLoading = Boolean(destKey) && destResult.key !== destKey;
  const data = destLoading ? null : destResult.data;
  const destError = destLoading ? '' : destResult.error;
  const destinations = data?.destinations ?? [];

  // Retries loading the terms list after an error.
  const retryTerms = () => setTermsVersion((v) => v + 1);

  // Retries loading the groups of the selected term after an error.
  const retryDestinations = () => setDestVersion((v) => v + 1);

  return (
    <Stack spacing={3}>
      <Box>
        <Button component={RouterLink} to="/" size="small" sx={{ mb: 1 }}>
          Back to home
        </Button>
        <Typography variant="h5" component="h1" gutterBottom>
          Swap Destinations
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Groups in the same term whose courses exactly match yours, with their complete weekly
          schedules.
        </Typography>
      </Box>

      {termsLoading && <CircularProgress aria-label="Loading terms" />}

      {!termsLoading && termsResult.error && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={retryTerms}>
              Retry
            </Button>
          }
        >
          {termsResult.error}
        </Alert>
      )}

      {!termsLoading && !termsResult.error && terms.length === 0 && (
        <Alert severity="info">You do not have a standard schedule yet.</Alert>
      )}

      {terms.length > 0 && (
        <>
          <FormControl
            size="small"
            sx={{ minWidth: 220, maxWidth: '100%', alignSelf: 'flex-start' }}
          >
            <InputLabel id="swap-term-label">Term</InputLabel>
            <Select
              labelId="swap-term-label"
              label="Term"
              value={selectedTerm}
              onChange={(e) => setTermChoice(e.target.value)}
            >
              {terms.map((t) => (
                <MenuItem key={t._id} value={t._id}>
                  {termLabel(t)} (Group {t.groupNumber})
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {destLoading && <CircularProgress aria-label="Loading groups" />}

          {destError && (
            <Alert
              severity="error"
              action={
                <Button color="inherit" size="small" onClick={retryDestinations}>
                  Retry
                </Button>
              }
            >
              {destError}
            </Alert>
          )}

          {data && (
            <>
              <Box component="section" aria-labelledby="your-group-heading">
                <Typography id="your-group-heading" variant="h6" component="h2" gutterBottom>
                  Your group
                </Typography>
                {data.currentGroup && <GroupSchedule group={data.currentGroup} showCourses />}
              </Box>

              <Box component="section" aria-labelledby="destinations-heading">
                <Typography id="destinations-heading" variant="h6" component="h2" gutterBottom>
                  Groups you could swap with
                </Typography>
                {destinations.length === 0 ? (
                  <Alert severity="info">
                    No other group in this term has exactly your courses.
                  </Alert>
                ) : (
                  <Stack spacing={2}>
                    {destinations.map((group) => (
                      <GroupSchedule key={group.templateId} group={group} />
                    ))}
                  </Stack>
                )}
              </Box>
            </>
          )}
        </>
      )}
    </Stack>
  );
}
