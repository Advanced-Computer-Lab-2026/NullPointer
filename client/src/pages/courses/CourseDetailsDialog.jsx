import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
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
  Stack,
  Typography,
} from '@mui/material';
import { getCourse } from '../../api/courses';
import { getErrorMessage } from '../../api/http';

const formatDate = (value) => dayjs(value).format('YYYY-MM-DD HH:mm');

function Field({ label, children }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Box>{children}</Box>
    </Box>
  );
}

function ChipList({ items }) {
  if (!items.length) return <Typography>None</Typography>;
  return (
    <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
      {items.map((item) => (
        <Chip key={item} label={item} size="small" />
      ))}
    </Stack>
  );
}

// REQ-19: every field of one course. onEdit(id) opens the edit form (REQ-20), onDelete(course) the delete dialog (REQ-21).
export default function CourseDetailsDialog({ courseId, onClose, onEdit, onDelete }) {
  const [course, setCourse] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    getCourse(courseId)
      .then((data) => {
        if (!cancelled) setCourse(data);
      })
      .catch((e) => {
        if (!cancelled) setError(getErrorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{course ? `${course.code} - ${course.name}` : 'Course details'}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error">{error}</Alert>}
        {!course && !error && (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
            <CircularProgress />
          </Box>
        )}
        {course && (
          <Stack spacing={2}>
            <Field label="Code">
              <Typography>{course.code}</Typography>
            </Field>
            <Field label="Name">
              <Typography>{course.name}</Typography>
            </Field>
            <Field label="Type">
              <Typography sx={{ textTransform: 'capitalize' }}>{course.type}</Typography>
            </Field>
            <Field label="Credit hours">
              <Typography>{course.creditHours}</Typography>
            </Field>
            <Field label="Lecture / tutorial / lab hours">
              <Typography>
                {course.lectureHours} / {course.tutorialHours} / {course.labHours}
              </Typography>
            </Field>
            <Field label="Majors">
              <ChipList items={course.majors} />
            </Field>
            <Field label="Recommended semester">
              {course.recommendedSemesters.length ? (
                course.recommendedSemesters.map((s) => (
                  <Typography key={s.major}>
                    {s.major}: semester {s.semester}
                  </Typography>
                ))
              ) : (
                <Typography>None</Typography>
              )}
            </Field>
            <Field label="Offering seasons">
              <ChipList items={course.offeringSeasons} />
            </Field>
            <Field label="Prerequisites">
              <ChipList items={course.prerequisites} />
            </Field>
            <Field label="Created">
              <Typography>{formatDate(course.createdAt)}</Typography>
            </Field>
            <Field label="Last updated">
              <Typography>{formatDate(course.updatedAt)}</Typography>
            </Field>
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button
          color="error"
          disabled={!course}
          onClick={() => onDelete(course)}
          sx={{ mr: 'auto' }}
        >
          Delete
        </Button>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" disabled={!course} onClick={() => onEdit(courseId)}>
          Edit
        </Button>
      </DialogActions>
    </Dialog>
  );
}
