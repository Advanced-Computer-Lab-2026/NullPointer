import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  Paper,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { getCourses } from '../../api/courses';
import { getErrorMessage } from '../../api/http';
import CourseFormDialog from './CourseFormDialog';
import CourseDetailsDialog from './CourseDetailsDialog';
import CourseDeleteDialog from './CourseDeleteDialog';
import ImportCoursesDialog from './ImportCoursesDialog';

const ROWS_PER_PAGE_OPTIONS = [10, 20, 50];

// REQ-19: the course catalogue. "Add course" (REQ-18) and Edit (REQ-20) open the form dialog, Delete (REQ-21) a
// confirmation dialog, "Import CSV" (REQ-128) the import dialog. Administrator only.
export default function CoursesPage() {
  const [courses, setCourses] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0); // TablePagination is 0-based, the server is 1-based
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null); // null = closed, { courseId: null } = create, { courseId } = edit
  const [detailsId, setDetailsId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null); // the course shown in the delete dialog
  const [importOpen, setImportOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // Every change of page, page size or a refresh (reloadKey) fetches the page again.
  useEffect(() => {
    let cancelled = false;
    getCourses({ page: page + 1, limit: rowsPerPage })
      .then(({ courses: rows, meta }) => {
        if (cancelled) return;
        setCourses(rows);
        setTotal(meta.total);
        setError('');
      })
      .catch((e) => {
        if (!cancelled) setError(getErrorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, rowsPerPage, reloadKey]);

  const reload = () => {
    setLoading(true);
    setReloadKey((key) => key + 1);
  };

  const handleSaved = (text) => {
    setForm(null);
    setMessage(text);
    reload();
  };

  const handleDeleted = () => {
    setDeleteTarget(null);
    setDetailsId(null);
    setMessage('Course deleted');
    if (courses.length === 1 && page > 0) {
      // The last course of this page is gone: go back one page (the page change fetches the list again).
      setLoading(true);
      setPage(page - 1);
    } else {
      reload();
    }
  };

  // The import has finished: close the dialog and load the table again (the page you were on stays).
  const handleImported = () => {
    setImportOpen(false);
    reload();
  };

  const openEdit = (id) => {
    setDetailsId(null);
    setForm({ courseId: id });
  };

  return (
    <>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
        <Typography variant="h5" component="h1">
          Course Catalogue
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button
            variant="outlined"
            startIcon={<UploadFileIcon />}
            onClick={() => setImportOpen(true)}
          >
            Import CSV
          </Button>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setForm({ courseId: null })}
          >
            Add course
          </Button>
        </Stack>
      </Stack>

      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={reload}>
              Retry
            </Button>
          }
        >
          {error}
        </Alert>
      )}

      <Paper>
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Code</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>Credit hours</TableCell>
                <TableCell>Majors</TableCell>
                <TableCell>Offering seasons</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {loading && (
                <TableRow>
                  <TableCell colSpan={7} align="center">
                    <Box sx={{ p: 3 }}>
                      <CircularProgress />
                    </Box>
                  </TableCell>
                </TableRow>
              )}
              {!loading && !error && courses.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} align="center">
                    No courses yet
                  </TableCell>
                </TableRow>
              )}
              {!loading &&
                courses.map((course) => (
                  <TableRow key={course._id} hover>
                    <TableCell>{course.code}</TableCell>
                    <TableCell>{course.name}</TableCell>
                    <TableCell sx={{ textTransform: 'capitalize' }}>{course.type}</TableCell>
                    <TableCell>{course.creditHours}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
                        {course.majors.map((major) => (
                          <Chip key={major} label={major} size="small" />
                        ))}
                      </Stack>
                    </TableCell>
                    <TableCell>{course.offeringSeasons.join(', ')}</TableCell>
                    <TableCell align="right">
                      <Tooltip title="View details">
                        <IconButton
                          aria-label={`View ${course.code}`}
                          onClick={() => setDetailsId(course._id)}
                        >
                          <VisibilityIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Edit">
                        <IconButton
                          aria-label={`Edit ${course.code}`}
                          onClick={() => openEdit(course._id)}
                        >
                          <EditIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete">
                        <IconButton
                          aria-label={`Delete ${course.code}`}
                          onClick={() => setDeleteTarget(course)}
                        >
                          <DeleteIcon />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination
          component="div"
          count={total}
          page={page}
          rowsPerPage={rowsPerPage}
          rowsPerPageOptions={ROWS_PER_PAGE_OPTIONS}
          onPageChange={(_event, newPage) => {
            setLoading(true);
            setPage(newPage);
          }}
          onRowsPerPageChange={(event) => {
            // Keep the first row that is on screen: with 10 rows per page, page 3 starts at row 21, and with 20 rows
            // per page row 21 starts page 2.
            const newRowsPerPage = Number(event.target.value);
            setLoading(true);
            setPage(Math.floor((page * rowsPerPage) / newRowsPerPage));
            setRowsPerPage(newRowsPerPage);
          }}
        />
      </Paper>

      {detailsId && (
        <CourseDetailsDialog
          courseId={detailsId}
          onClose={() => setDetailsId(null)}
          onEdit={openEdit}
          onDelete={setDeleteTarget}
        />
      )}
      {importOpen && (
        <ImportCoursesDialog onClose={() => setImportOpen(false)} onImported={handleImported} />
      )}
      <CourseDeleteDialog
        open={Boolean(deleteTarget)}
        course={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={handleDeleted}
      />
      {form && (
        <CourseFormDialog
          courseId={form.courseId}
          onClose={() => setForm(null)}
          onSaved={handleSaved}
        />
      )}
      <Snackbar
        open={Boolean(message)}
        autoHideDuration={4000}
        onClose={() => setMessage('')}
        message={message}
      />
    </>
  );
}
