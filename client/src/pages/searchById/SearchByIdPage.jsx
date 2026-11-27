import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { InlineAlert, PageContainer, PageHeader, PageTabs } from '../../ui';
import useAuth from '../../hooks/useAuth';
import { PATH, STUDENT_ID_PATTERN, tabsForRole } from './searchTabs';
import { getErrorMessage } from '../../api/http';

// Search by ID (UI revamp): one place for every page that starts from a student ID. Each tab takes the ID and opens
// the page that already does the work (schedules, the student hub, the advising summary, academic history, the
// bachelor project). This page calls only existing endpoints to decide WHERE to go; it shows no data itself.
export default function SearchByIdPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tabs = tabsForRole(user.role);
  const tab = tabs.find((t) => t.key === searchParams.get('tab')) ?? tabs[0];

  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const trimmed = code.trim();
  const invalid = trimmed !== '' && !STUDENT_ID_PATTERN.test(trimmed);
  const help = typeof tab.help === 'string' ? tab.help : tab.help[user.role];

  async function handleSubmit(event) {
    event.preventDefault();
    if (!trimmed || invalid || busy) return;
    setBusy(true);
    setError('');
    try {
      const to = await tab.resolve(trimmed, user.role);
      navigate(to, {
        state: {
          trail: [{ label: 'Search by ID', to: `${PATH}?tab=${tab.key}` }],
          label: tab.label,
        },
      });
    } catch (err) {
      setError(err?.response ? getErrorMessage(err) : err.message);
      setBusy(false);
    }
  }

  return (
    <PageContainer>
      <PageTabs
        tabs={tabs.map((t) => ({ label: t.label, path: t.key, to: `${PATH}?tab=${t.key}` }))}
        value={tab.key}
      />
      <PageHeader
        title="Search by ID"
        description="Enter a student ID to go straight to the page you need."
      />

      {/* One section only, so no numbered section header (UI revamp). key: a new tab starts with an empty form. */}
      <Stack key={tab.key} spacing={2} sx={{ maxWidth: 720 }}>
        <Typography color="text.secondary">{help}</Typography>
        <Stack
          component="form"
          onSubmit={handleSubmit}
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ alignItems: 'flex-start' }}
          aria-label={`${tab.label} by student ID`}
        >
          <TextField
            label="Student ID"
            placeholder="64-10001"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setError('');
            }}
            error={invalid}
            helperText={invalid ? 'Student IDs look like 64-10001' : 'For example 64-10001'}
            autoFocus
            sx={{ width: { xs: '100%', sm: 320 } }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon color="action" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Button
            type="submit"
            variant="contained"
            disabled={!trimmed || invalid || busy}
            endIcon={<ArrowForwardIcon />}
            sx={{ mt: { sm: 1 } }}
          >
            {busy ? 'Finding…' : tab.button}
          </Button>
        </Stack>
        {error && <InlineAlert severity="error">{error}</InlineAlert>}
      </Stack>
    </PageContainer>
  );
}
