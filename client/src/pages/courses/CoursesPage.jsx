import { useEffect, useState } from 'react';
import { Box, Button, Chip, IconButton, Stack, Tooltip } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { getCourses } from '../../api/courses';
import { getErrorMessage } from '../../api/http';
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  useNotify,
  useUrlListState,
  recordCount,
} from '../../ui';
import CourseFormDialog from './CourseFormDialog';
import CourseDetailsDialog from './CourseDetailsDialog';
import CourseDeleteDialog from './CourseDeleteDialog';
import ImportCoursesDialog from './ImportCoursesDialog';

const PAGE_SIZE = 10;

// REQ-19: the course catalogue. "Add course" (REQ-18) and Edit (REQ-20) open the form dialog, Delete (REQ-21) a
// confirmation dialog, "Import CSV" (REQ-128) the import dialog. Administrator only.
export default function CoursesPage() {
  const notify = useNotify();
  const [courses, setCourses] = useState([]);
  const [meta, setMeta] = useState(null);
  const { page, setPage } = useUrlListState({}); // the page lives in the URL (?page=2); the server pages from 1
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null); // null = closed, { courseId: null } = create, { courseId } = edit
  const [detailsId, setDetailsId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null); // the course shown in the delete dialog
  const [importOpen, setImportOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Every change of page or a refresh (reloadKey) fetches the page again.
  useEffect(() => {
    let cancelled = false;
    getCourses({ page, limit: PAGE_SIZE })
      .then(({ courses: rows, meta: pageMeta }) => {
        if (cancelled) return;
        setCourses(rows);
        setMeta(pageMeta);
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
  }, [page, reloadKey]);

  const reload = () => {
    setLoading(true);
    setReloadKey((key) => key + 1);
  };

  const handleSaved = (text) => {
    setForm(null);
    notify.success(text);
    reload();
  };

  const handleDeleted = () => {
    setDeleteTarget(null);
    setDetailsId(null);
    notify.success('Course deleted');
    if (courses.length === 1 && page > 1) {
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

  const changePage = (next) => {
    setLoading(true);
    setPage(next);
  };

  const columns = [
    { key: 'code', header: 'Code' },
    { key: 'name', header: 'Name' },
    {
      key: 'type',
      header: 'Type',
      render: (course) => (
        <Box component="span" sx={{ textTransform: 'capitalize' }}>
          {course.type}
        </Box>
      ),
    },
    { key: 'creditHours', header: 'Credit hours' },
    {
      key: 'majors',
      header: 'Majors',
      render: (course) => (
        <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {course.majors.map((major) => (
            <Chip key={major} label={major} size="small" />
          ))}
        </Stack>
      ),
    },
    {
      key: 'offeringSeasons',
      header: 'Offering seasons',
      render: (course) => course.offeringSeasons.join(', '),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (course) => (
        <>
          <Tooltip title="View details">
            <IconButton aria-label={`View ${course.code}`} onClick={() => setDetailsId(course._id)}>
              <VisibilityIcon />
            </IconButton>
          </Tooltip>
          <Tooltip title="Edit">
            <IconButton aria-label={`Edit ${course.code}`} onClick={() => openEdit(course._id)}>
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
        </>
      ),
    },
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        count={recordCount({ loading, meta, rows: courses, noun: 'course' })}
        title="Course catalogue"
        description="Add, edit or delete a course, or import many from a CSV file."
        actions={
          <>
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
          </>
        }
      />

      <SectionCard flush>
        {/* The header row of the table (Code, Name, ... Actions) in the brand colour, so it stands out from the rows. */}
        <Box
          sx={{
            '& .MuiTableHead-root .MuiTableCell-root': {
              bgcolor: 'primary.main',
              color: 'primary.contrastText',
            },
            '& .MuiTableHead-root .MuiTableCell-root:first-of-type': { borderTopLeftRadius: 8 },
            '& .MuiTableHead-root .MuiTableCell-root:last-of-type': { borderTopRightRadius: 8 },
          }}
        >
          <DataTable
            fill
            columns={columns}
            rows={loading ? [] : courses}
            getRowId={(course) => course._id}
            loading={loading}
            error={error}
            onRetry={reload}
            meta={meta}
            onPageChange={changePage}
            emptyTitle="No courses yet"
            emptyDescription="Add a course or import a CSV file to start the catalogue."
          />
        </Box>
      </SectionCard>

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
    </PageContainer>
  );
}
