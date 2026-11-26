import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { getMyCourse } from '../api/schedules';
import { getErrorMessage } from '../api/http';
import { InlineAlert, LoadingState } from '../ui';
import { SLOT_TYPE_LABELS, slotTone, weekLabel } from '../utils/scheduleConstants';

function SessionList({ title, type, sessions }) {
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
        {title}
      </Typography>
      {sessions.length === 0 ? (
        <Typography variant="body2" color="textSecondary">
          This course has no {title.toLowerCase()}.
        </Typography>
      ) : (
        <Stack spacing={1}>
          {sessions.map((s) => (
            <Box
              key={s.slotId}
              sx={(theme) => {
                const tone = slotTone(theme, type);
                return {
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: '110px 120px 1fr' },
                  gap: { xs: 0.25, sm: 2 },
                  alignItems: 'center',
                  px: 1.5,
                  py: 1.25,
                  borderRadius: 1.5,
                  bgcolor: tone.bg,
                  borderLeft: `3px ${s.week ? 'dashed' : 'solid'} ${tone.main}`,
                };
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {s.day}
              </Typography>
              <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                {s.startTime}–{s.endTime}
              </Typography>
              <Typography variant="body2" color="textSecondary">
                {SLOT_TYPE_LABELS[type]} group {s.groupNumber}, room {s.room}
                {s.week ? `. ${weekLabel(s.week)}` : ''}
              </Typography>
            </Box>
          ))}
        </Stack>
      )}
    </Box>
  );
}

function Fact({ label, value }) {
  return (
    <Box>
      <Typography variant="caption" color="textSecondary" sx={{ display: 'block' }}>
        {label}
      </Typography>
      <Typography sx={{ fontWeight: 700 }}>{value}</Typography>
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
    <Dialog
      open={Boolean(offeringId)}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby="course-details-title"
      slotProps={{ paper: { sx: { borderRadius: 3 } } }}
    >
      <Box sx={{ px: 3, pt: 3, pb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Box id="course-details-title">
            <Typography color="primary" sx={{ fontWeight: 700 }}>
              {course?.code ?? 'Course details'}
            </Typography>
            <Typography variant="h5" component="h2" sx={{ fontWeight: 700, lineHeight: 1.25 }}>
              {course?.name ?? ''}
            </Typography>
          </Box>
          <IconButton aria-label="Close" onClick={onClose} sx={{ mt: -1, mr: -1 }}>
            <CloseIcon />
          </IconButton>
        </Stack>
        {course && (
          <Stack direction="row" useFlexGap spacing={4} sx={{ mt: 2, flexWrap: 'wrap', rowGap: 1.5 }}>
            <Fact label="Credit hours" value={course.creditHours} />
            <Fact label="Hours per week" value={course.weeklyHours} />
            <Fact label="Classes per week" value={course.totalSessions} />
            {course.instructors.length > 0 && (
              <Fact
                label={course.instructors.length > 1 ? 'Instructors' : 'Instructor'}
                value={course.instructors.join(', ')}
              />
            )}
          </Stack>
        )}
      </Box>
      <DialogContent sx={{ px: 3, py: 2.5 }}>
        {loading && <LoadingState variant="list" rows={3} />}
        {error && (
          <InlineAlert severity="error" title="Could not load this course">
            {error}
          </InlineAlert>
        )}
        {course && (
          <Stack spacing={2.5}>
            <SessionList title="Lectures" type="lecture" sessions={course.lectures} />
            <SessionList title="Tutorials" type="tutorial" sessions={course.tutorials} />
            <SessionList title="Labs" type="lab" sessions={course.labs} />
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
