import { useState } from 'react';
import { Box, Button, Link, Stack, Typography } from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { importCourses } from '../../api/courses';
import { getErrorMessage } from '../../api/http';
import { DataTable, FormDialog, InlineAlert, useNotify } from '../../ui';

// The rows the server refuses, one line each (the table is captioned "Import errors").
const ERROR_COLUMNS = [
  { key: 'path', header: 'Row / field' },
  { key: 'message', header: 'Message' },
];

const TEMPLATE_URL = '/course-import-template.csv';

const formatSize = (bytes) =>
  bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

// REQ-128: import many courses from a CSV file. onImported({ created, updated, total }) is called on success.
// The page mounts this dialog each time it opens, so the file and the errors always start empty.
export default function ImportCoursesDialog({ onClose, onImported }) {
  const notify = useNotify();
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null); // { message, details } of the failed import

  const handleFileChange = (event) => {
    const picked = event.target.files?.[0];
    event.target.value = ''; // so the same file can be chosen again after a fix
    setError(null);
    if (!picked) return;
    if (!/\.csv$/i.test(picked.name)) {
      setFile(null);
      setFileError('Only .csv files can be imported');
      return;
    }
    setFileError('');
    setFile(picked);
  };

  const handleImport = async () => {
    if (loading) return;
    // Import is always pressable. Without a valid file it says what to do instead of sending anything.
    if (!file) {
      if (!fileError) setFileError('Choose a CSV file to import');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const result = await importCourses(file);
      notify.success(
        `Imported ${result.total} ${result.total === 1 ? 'course' : 'courses'} (${result.created} new, ${result.updated} updated).`,
      );
      onImported(result);
    } catch (e) {
      const details = e.response?.data?.details;
      setError({
        message: getErrorMessage(e),
        details: Array.isArray(details) && details.length ? details : null,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (!loading) onClose();
  };

  return (
    <FormDialog
      open
      title="Import courses from a CSV file"
      submitLabel="Import"
      loading={loading}
      onClose={handleClose}
      onSubmit={handleImport}
      maxWidth="md"
    >
      <Box>
        <Typography variant="body2">
          <strong>Required columns:</strong> code, name, creditHours, type, majors,
          recommendedSemesters, offeringSeasons, prerequisites. <strong>Optional columns:</strong>{' '}
          lectureHours, tutorialHours, labHours.
        </Typography>
        <Typography variant="body2" sx={{ mt: 1 }}>
          Separate several values in one cell with &quot;|&quot;, for example majors{' '}
          <em>CSEN|DMET</em>. Write recommended semesters as MAJOR:number, for example{' '}
          <em>CSEN:1|DMET:2</em>. The prerequisites column must exist, but its cells may be empty.
          Every row must be complete: if any row is invalid, nothing is imported.
        </Typography>
        <Typography variant="body2" sx={{ mt: 1 }}>
          Not sure how to write the file? Start from the template:{' '}
          <Link href={TEMPLATE_URL} download>
            Download template
          </Link>
        </Typography>
      </Box>

      <Box>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <Button
            component="label"
            variant="outlined"
            startIcon={<UploadFileIcon />}
            disabled={loading}
          >
            Choose CSV file
            <input
              type="file"
              hidden
              accept=".csv,text/csv"
              aria-label="CSV file"
              onChange={handleFileChange}
            />
          </Button>
          {file && (
            <Typography variant="body2">
              {file.name} ({formatSize(file.size)})
            </Typography>
          )}
        </Stack>
        {fileError && (
          <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.5 }}>
            {fileError}
          </Typography>
        )}
      </Box>

      {error && (
        <InlineAlert severity="error">
          {error.details ? 'Import failed, nothing was imported' : error.message}
        </InlineAlert>
      )}
      {error?.details && (
        <DataTable
          dense
          caption="Import errors"
          columns={ERROR_COLUMNS}
          rows={error.details.map((detail, index) => ({ ...detail, rowId: index }))}
          getRowId={(detail) => detail.rowId}
        />
      )}
    </FormDialog>
  );
}
