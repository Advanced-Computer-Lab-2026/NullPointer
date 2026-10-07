import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { downloadTranscriptPdf, getTranscript } from '../../api/academicHistory';
import { getErrorMessage } from '../../api/http';
import { SITTING_LABELS } from '../../utils/constants';
import HistoryTable from './HistoryTable';

const RESULT_LABELS = {
  passed: 'Passed',
  failed: 'Failed',
  current: 'In progress',
  unattended: 'Unattended',
};

const columns = [
  { label: 'Code', render: (r) => r.courseCode },
  { label: 'Course', render: (r) => r.courseName },
  { label: 'Credit hours', render: (r) => r.creditHours },
  { label: 'Sitting', render: (r) => SITTING_LABELS[r.sitting] ?? r.sitting },
  { label: 'Result', render: (r) => r.grade ?? RESULT_LABELS[r.status] ?? r.status },
  { label: 'Grade points', render: (r) => r.gradePoint ?? '-' },
];

// REQ-055: pick an attended academic year and see its transcript. REQ-056: download it as a PDF.
// Mount with key={target} so the selected year resets when another student is opened.
export default function TranscriptSection({ target, years }) {
  const [year, setYear] = useState('');
  const [loaded, setLoaded] = useState({ key: null, transcript: null, error: '' });
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const key = year ? `${target}|${year}` : null;

  useEffect(() => {
    if (!key) return undefined;
    let active = true;
    getTranscript(target, year)
      .then((transcript) => active && setLoaded({ key, transcript, error: '' }))
      .catch((e) => active && setLoaded({ key, transcript: null, error: getErrorMessage(e) }));
    return () => {
      active = false;
    };
  }, [key, target, year]);

  const isCurrent = key !== null && loaded.key === key;
  const transcript = isCurrent ? loaded.transcript : null;
  const error = isCurrent ? loaded.error : '';
  const loading = key !== null && !isCurrent;

  const changeYear = (e) => {
    setYear(e.target.value);
    setDownloadError('');
  };

  const handleDownload = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      await downloadTranscriptPdf(target, year);
    } catch (e) {
      setDownloadError(getErrorMessage(e));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Paper sx={{ p: 2, mt: 3 }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Transcript
      </Typography>
      {years.length === 0 ? (
        <Alert severity="info">No academic years recorded yet.</Alert>
      ) : (
        <Stack
          direction="row"
          spacing={2}
          sx={{ mb: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}
        >
          <TextField
            select
            size="small"
            label="Academic year"
            value={year}
            onChange={changeYear}
            sx={{ minWidth: 200 }}
          >
            {years.map((y) => (
              <MenuItem key={y} value={y}>
                {y}
              </MenuItem>
            ))}
          </TextField>
          <Button variant="outlined" disabled={!transcript || downloading} onClick={handleDownload}>
            {downloading ? 'Preparing PDF...' : 'Download PDF'}
          </Button>
        </Stack>
      )}

      {!year && years.length > 0 && (
        <Alert severity="info">Select an academic year to view its transcript.</Alert>
      )}
      {loading && <CircularProgress aria-label="Loading transcript" />}
      {error && <Alert severity="error">{error}</Alert>}
      {downloadError && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {downloadError}
        </Alert>
      )}

      {transcript?.terms.map((term) => (
        <Box key={term.season} sx={{ mb: 2 }}>
          <Typography variant="subtitle1" component="h3" fontWeight={600} gutterBottom>
            {term.season} {transcript.academicYear}
          </Typography>
          <HistoryTable
            label={`${term.season} results`}
            columns={columns}
            rows={term.results}
            rowKey={(r) => `${r.courseCode}-${r.sitting}`}
            emptyText="No results."
          />
        </Box>
      ))}
    </Paper>
  );
}
