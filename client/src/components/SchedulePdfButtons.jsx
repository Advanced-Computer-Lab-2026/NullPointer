import { useState } from 'react';
import { Button, Stack, Tooltip, Typography } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import PrintIcon from '@mui/icons-material/Print';
import { getMySchedulePdf } from '../api/schedules';
import { getErrorMessage } from '../api/http';
import { InlineAlert } from '../ui';

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// Loads the PDF in a hidden frame and opens the browser's print dialog for it.
function printBlob(blob) {
  const url = URL.createObjectURL(blob);
  const frame = document.createElement('iframe');
  frame.title = 'Schedule PDF';
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.src = url;
  frame.onload = () => {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } catch {
      window.open(url, '_blank'); // printing from the frame was blocked: open the PDF in a new tab instead
    }
  };
  document.body.appendChild(frame);
  setTimeout(() => {
    frame.remove();
    URL.revokeObjectURL(url);
  }, 60_000);
}

// REQ-049: download or print the student's processed schedule. Disabled until the schedule is processed.
export default function SchedulePdfButtons({ isFinal }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function run(action) {
    setBusy(action);
    setError('');
    try {
      if (action === 'download') {
        const { blob, fileName } = await getMySchedulePdf('attachment');
        downloadBlob(blob, fileName);
      } else {
        const { blob } = await getMySchedulePdf('inline');
        printBlob(blob);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  const hint = isFinal ? '' : 'Available once your schedule is processed';

  return (
    <Stack spacing={1} sx={{ alignItems: { md: 'flex-end' } }}>
      <Stack direction="row" spacing={1}>
        <Tooltip title={hint}>
          <span>
            <Button
              variant="outlined"
              startIcon={<DownloadIcon />}
              onClick={() => run('download')}
              disabled={!isFinal || Boolean(busy)}
            >
              {busy === 'download' ? 'Preparing…' : 'Download PDF'}
            </Button>
          </span>
        </Tooltip>
        <Tooltip title={hint}>
          <span>
            <Button
              variant="contained"
              startIcon={<PrintIcon />}
              onClick={() => run('print')}
              disabled={!isFinal || Boolean(busy)}
            >
              {busy === 'print' ? 'Preparing…' : 'Print'}
            </Button>
          </span>
        </Tooltip>
      </Stack>
      {!isFinal && (
        <Typography variant="caption" color="textSecondary">
          {hint}
        </Typography>
      )}
      {error && (
        <InlineAlert severity="error" onClose={() => setError('')}>
          {error}
        </InlineAlert>
      )}
    </Stack>
  );
}
