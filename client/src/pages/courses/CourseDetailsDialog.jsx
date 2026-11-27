import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import { getCourse } from '../../api/courses';
import { getErrorMessage } from '../../api/http';
import { DetailsList, FormDialog, LoadingState } from '../../ui';

const formatDate = (value) => dayjs(value).format('YYYY-MM-DD HH:mm');

function ChipList({ items }) {
  if (!items.length) return 'None';
  return (
    <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
      {items.map((item) => (
        <Chip key={item} label={item} size="small" />
      ))}
    </Stack>
  );
}

// REQ-19: every field of one course. onEdit(id) opens the edit form (REQ-20), onDelete(course) the delete dialog (REQ-21).
// It is a read-only view: the main button is Edit, Close closes it, Delete sits at the far left of the same row.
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

  const items = course && [
    { label: 'Code', value: course.code },
    { label: 'Name', value: course.name },
    {
      label: 'Type',
      value: (
        <Box component="span" sx={{ textTransform: 'capitalize' }}>
          {course.type}
        </Box>
      ),
    },
    { label: 'Credit hours', value: course.creditHours },
    {
      label: 'Lecture / tutorial / lab hours',
      value: `${course.lectureHours} / ${course.tutorialHours} / ${course.labHours}`,
    },
    { label: 'Majors', value: <ChipList items={course.majors} /> },
    {
      label: 'Recommended semester',
      value: course.recommendedSemesters.length
        ? course.recommendedSemesters.map((s) => (
            <Typography key={s.major} component="span" sx={{ display: 'block' }}>
              {s.major}: semester {s.semester}
            </Typography>
          ))
        : 'None',
    },
    { label: 'Offering seasons', value: <ChipList items={course.offeringSeasons} /> },
    { label: 'Prerequisites', value: <ChipList items={course.prerequisites} /> },
    { label: 'Created', value: formatDate(course.createdAt) },
    { label: 'Last updated', value: formatDate(course.updatedAt) },
  ];

  return (
    <FormDialog
      open
      title={course ? `${course.code} - ${course.name}` : 'Course details'}
      submitLabel="Edit"
      cancelLabel="Close"
      startAction={
        course && (
          <Button color="error" onClick={() => onDelete(course)}>
            Delete
          </Button>
        )
      }
      error={error}
      onClose={onClose}
      onSubmit={() => {
        if (course) onEdit(courseId);
      }}
      maxWidth="md"
    >
      {!course && !error && <LoadingState variant="list" rows={4} />}
      {/* A wide card with the same dark header as the courses table, and the fields in three columns. */}
      {course && (
        <Box
          sx={{
            borderRadius: 2,
            overflow: 'hidden',
            border: '1px solid',
            borderColor: 'divider',
          }}
        >
          <Typography
            component="div"
            variant="overline"
            sx={{
              display: 'block',
              px: 2.5,
              py: 1.25,
              fontWeight: 700,
              letterSpacing: '0.08em',
              bgcolor: 'primary.main',
              color: 'primary.contrastText',
            }}
          >
            Course details
          </Typography>
          {/* Each field gets a thin accent line on its left, so the fields read as separate blocks. */}
          <Box
            sx={{
              p: 2.5,
              '& dl > div': {
                pl: 1.5,
                borderLeft: '2px solid',
                borderColor: 'primary.main',
              },
            }}
          >
            <DetailsList items={items} columns={3} />
          </Box>
        </Box>
      )}
    </FormDialog>
  );
}
