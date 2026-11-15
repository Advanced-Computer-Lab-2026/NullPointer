import { useState } from 'react';
import { Box, Typography } from '@mui/material';
import { deleteCourse } from '../../api/courses';
import { getErrorMessage } from '../../api/http';
import { ConfirmDialog } from '../../ui';

// What the server lists when a course is in use (409): one section per kind of use, in this order.
const USES = [
  { path: 'prerequisites', title: 'Prerequisites' },
  { path: 'offerings', title: 'Offerings' },
  { path: 'academicRecords', title: 'Academic records' },
];

// REQ-21: asks for confirmation, then deletes the course. onDeleted(result) gets { _id, code, name }.
// A course that is in use cannot be deleted: the server answers 409, this dialog shows the message as an error with the
// list of what uses the course, and the Delete button then does nothing (the other button reads Close).
export default function CourseDeleteDialog({ open, course, onClose, onDeleted }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [uses, setUses] = useState(null); // null, or the list of what uses the course after a 409

  const handleDelete = async () => {
    if (uses) return; // the course is in use: deleting it again would only be refused again
    setError('');
    setDeleting(true);
    try {
      const result = await deleteCourse(course._id);
      onDeleted(result);
    } catch (e) {
      setError(getErrorMessage(e));
      if (e.response?.status === 409) setUses(e.response.data?.details ?? []);
    } finally {
      setDeleting(false);
    }
  };

  const handleClose = () => {
    setError('');
    setUses(null);
    onClose();
  };

  // ConfirmDialog writes its description inside a paragraph, so everything here is inline (spans) laid out as blocks.
  const description = (
    <>
      {error && (
        <Typography component="span" color="error" sx={{ display: 'block', mb: 2 }}>
          {error}
        </Typography>
      )}
      {uses && (
        <Box
          component="span"
          role="region"
          aria-label="What uses this course"
          sx={{ display: 'block', maxHeight: 300, overflow: 'auto' }}
        >
          {USES.map(({ path, title }) => {
            const entries = uses.filter((detail) => detail.path === path);
            if (!entries.length) return null;
            return (
              <Box key={path} component="span" sx={{ display: 'block', mb: 1.5 }}>
                <Typography variant="subtitle2" component="span" sx={{ display: 'block' }}>
                  {title}
                </Typography>
                <Box component="span" role="list" sx={{ display: 'block' }}>
                  {entries.map((entry, index) => (
                    <Box
                      key={`${path}-${index}`}
                      component="span"
                      role="listitem"
                      sx={{ display: 'block' }}
                    >
                      {entry.message}
                    </Box>
                  ))}
                </Box>
              </Box>
            );
          })}
        </Box>
      )}
      {course && !uses && (
        <>
          Delete &quot;{course.code} - {course.name}&quot;? This cannot be undone.
        </>
      )}
    </>
  );

  return (
    <ConfirmDialog
      open={open}
      title="Delete course"
      description={description}
      confirmLabel="Delete"
      cancelLabel={uses ? 'Close' : 'Cancel'}
      tone={uses ? 'inherit' : 'error'}
      loading={deleting}
      onConfirm={handleDelete}
      onClose={handleClose}
    />
  );
}
