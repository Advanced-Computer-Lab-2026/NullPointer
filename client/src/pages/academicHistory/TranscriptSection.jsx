import { useEffect, useState } from 'react';
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import { downloadTranscriptPdf, getTranscript } from '../../api/academicHistory';
import { getErrorMessage } from '../../api/http';
import { SITTING_LABELS } from '../../utils/constants';
import HistoryTable from './HistoryTable';
import { ErrorState, InlineAlert, LoadingState, SectionCard } from '../../ui';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';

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

  // UI revamp: a kit section; the year picker and the download sit on the right of its header.
  return (
    <SectionCard icon={HistoryEduOutlinedIcon}
      title="Transcript"
      actions={
        years.length > 0 && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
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
            <Button
              variant="outlined"
              startIcon={<DownloadOutlinedIcon />}
              disabled={!transcript || downloading}
              loading={downloading}
              onClick={handleDownload}
              sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              Download PDF
            </Button>
          </Stack>
        )
      }
    >
      <Stack spacing={2}>
        {years.length === 0 && (
          <InlineAlert severity="info">No academic years recorded yet.</InlineAlert>
        )}
        {!year && years.length > 0 && (
          <InlineAlert severity="info">Select an academic year to view its transcript.</InlineAlert>
        )}
        {loading && <LoadingState variant="list" rows={4} />}
        {error && <ErrorState title="Could not load the transcript" message={error} />}
        {downloadError && <InlineAlert severity="error">{downloadError}</InlineAlert>}

        {transcript?.terms.map((term) => (
          <Box key={term.season}>
            <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 700, mb: 1 }}>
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
      </Stack>
    </SectionCard>
  );
}
