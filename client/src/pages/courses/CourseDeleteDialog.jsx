import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
  Typography,
} from '@mui/material';
import { deleteCourse } from '../../api/courses';
import { getErrorMessage } from '../../api/http';

// What the server lists when a course is in use (409): one section per kind of use, in this order.
const USES = [
  { path: 'prerequisites', title: 'Prerequisites' },
  { path: 'offerings', title: 'Offerings' },
  { path: 'academicRecords', title: 'Academic records' },
];

// REQ-21: asks for confirmation, then deletes the course. onDeleted(result) gets { _id, code, name }.
// A course that is in use cannot be deleted: the server answers 409 and this dialog lists what uses it.
export default function CourseDeleteDialog({ open, course, onClose, onDeleted }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [uses, setUses] = useState(null); // null, or the list of what uses the course after a 409

  const handleDelete = async () => {
    setError('');
    setUses(null);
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
    if (deleting) return;
    setError('');
    setUses(null);
    onClose();
  };

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="xs">
      <DialogTitle>Delete course</DialogTitle>
      <DialogContent>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        {uses && (
          <Box
            role="region"
            aria-label="What uses this course"
            sx={{ maxHeight: 300, overflow: 'auto' }}
          >
            {USES.map(({ path, title }) => {
              const entries = uses.filter((detail) => detail.path === path);
              if (!entries.length) return null;
              return (
                <Box key={path} sx={{ mb: 1.5 }}>
                  <Typography variant="subtitle2">{title}</Typography>
                  <List dense disablePadding>
                    {entries.map((entry, index) => (
                      <ListItem key={`${path}-${index}`} disableGutters sx={{ py: 0 }}>
                        <ListItemText primary={entry.message} />
                      </ListItem>
                    ))}
                  </List>
                </Box>
              );
            })}
          </Box>
        )}
        {course && !uses && (
          <DialogContentText>
            Delete &quot;{course.code} - {course.name}&quot;? This cannot be undone.
          </DialogContentText>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} disabled={deleting}>
          {uses ? 'Close' : 'Cancel'}
        </Button>
        {!uses && (
          <Button
            color="error"
            variant="contained"
            onClick={handleDelete}
            disabled={deleting}
            startIcon={deleting ? <CircularProgress size={16} color="inherit" /> : null}
          >
            Delete
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
