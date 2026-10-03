import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Stack,
  Typography,
} from '@mui/material';
import { getMyCourse } from '../api/schedules';
import { getErrorMessage } from '../api/http';
import { SESSION_COLORS, SLOT_TYPE_LABELS } from '../utils/scheduleConstants';

function SessionList({ title, type, sessions }) {
  const color = SESSION_COLORS[type];
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 0.75 }}>
        {title}
      </Typography>
      {sessions.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          None for this course
        </Typography>
      ) : (
        <Stack spacing={0.75}>
          {sessions.map((s) => (
            <Box
              key={s.slotId}
              sx={{
                p: 1,
                borderRadius: 1,
                bgcolor: color.bg,
                borderLeft: `4px solid ${color.border}`,
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {s.day} · {s.startTime} - {s.endTime}
              </Typography>
              <Typography variant="caption">
                {SLOT_TYPE_LABELS[type]} group {s.groupNumber} · Room {s.room}
              </Typography>
            </Box>
          ))}
        </Stack>
      )}
    </Box>
  );
}

// REQ-033: the selected registered course with its lecture, tutorial and lab details.
// Open it with an offeringId; onClose clears it. Give it key={offeringId} so it reloads for each course.
export default function CourseDetailsDialog({ offeringId, onClose }) {
  const [state, setState] = useState({ loading: Boolean(offeringId), course: null, error: '' });

  useEffect(() => {
    if (!offeringId) return undefined;
    let active = true;
    getMyCourse(offeringId)
      .then((data) => active && setState({ loading: false, course: data.course, error: '' }))
      .catch(
        (err) => active && setState({ loading: false, course: null, error: getErrorMessage(err) }),
      );
    return () => {
      active = false;
    };
  }, [offeringId]);

  const { loading, course, error } = state;

  return (
    <Dialog open={Boolean(offeringId)} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{course ? `${course.code} · ${course.name}` : 'Course details'}</DialogTitle>
      <DialogContent dividers>
        {loading && (
          <Box sx={{ py: 4, textAlign: 'center' }}>
            <CircularProgress />
          </Box>
        )}
        {error && <Alert severity="error">{error}</Alert>}
        {course && (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
              <Chip label={`${course.creditHours} credit hours`} color="primary" />
              <Chip label={`${course.weeklyHours} hours / week`} variant="outlined" />
              <Chip label={`${course.totalSessions} sessions / week`} variant="outlined" />
              {course.courseType && (
                <Chip
                  label={course.courseType}
                  variant="outlined"
                  sx={{ textTransform: 'capitalize' }}
                />
              )}
            </Stack>
            {course.instructors.length > 0 && (
              <Typography variant="body2">
                <strong>Instructor{course.instructors.length > 1 ? 's' : ''}:</strong>{' '}
                {course.instructors.join(', ')}
              </Typography>
            )}
            <Divider />
            <SessionList title="Lectures" type="lecture" sessions={course.lectures} />
            <SessionList title="Tutorials" type="tutorial" sessions={course.tutorials} />
            <SessionList title="Labs" type="lab" sessions={course.labs} />
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}