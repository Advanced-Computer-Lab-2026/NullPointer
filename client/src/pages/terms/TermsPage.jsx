import { useState } from 'react';
import {
  Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, MenuItem,
  Paper, Stack, TextField, Typography,
} from '@mui/material';
import { createTerm, updateTerm } from '../../api/terms';
import { getErrorMessage } from '../../api/http';
import { TERM_SEASONS } from '../../utils/constants';
import { emptyTermValues, TERM_FIELDS, validateTermPayload } from '../../utils/terms';

// Manage administrator term creation and explicit partial updates using existing endpoints.
export default function TermsPage() {
  const [mode, setMode] = useState('create');
  const [values, setValues] = useState(emptyTermValues);
  const [selected, setSelected] = useState({});
  const [termId, setTermId] = useState('');
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [savedTerm, setSavedTerm] = useState(null);
  const updating = mode === 'update';

  // Clear stale feedback when the administrator changes the task.
  function changeMode(nextMode) {
    setMode(nextMode);
    setErrors({});
    setMessage('');
    setSuccess('');
  }

  // Change one input while retaining all other drafts.
  function changeField(event) {
    setValues({ ...values, [event.target.name]: event.target.value });
    setErrors({ ...errors, [event.target.name]: undefined });
    setSuccess('');
  }

  // Opt fields into partial updates instead of accidentally replacing omitted values.
  function toggleField(event) {
    setSelected({ ...selected, [event.target.name]: event.target.checked });
    setErrors({});
    setSuccess('');
  }

  // Validate the target ID on submission and keep the typed ID visible on failures.
  function changeTermId(event) {
    setTermId(event.target.value);
    setErrors({ ...errors, termId: undefined });
    setSuccess('');
  }

  // Prepare an update from the full server response without losing timestamp precision.
  function editSavedTerm() {
    const nextValues = emptyTermValues();
    for (const field of TERM_FIELDS) nextValues[field.name] = savedTerm[field.name] ?? '';
    setValues(nextValues);
    setTermId(savedTerm._id);
    setSelected({});
    changeMode('update');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Submit a complete creation or only selected updates and display server validation details.
  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    const payload = {};
    for (const field of TERM_FIELDS) {
      if (!updating || selected[field.name]) payload[field.name] = values[field.name].trim();
    }
    const nextErrors = validateTermPayload(payload, updating ? termId.trim() : undefined);
    setErrors(nextErrors);
    setMessage('');
    setSuccess('');
    if (Object.keys(nextErrors).length) {
      setMessage(nextErrors.form || 'Check the highlighted fields before saving.');
      return;
    }
    setSubmitting(true);
    try {
      const term = updating
        ? await updateTerm(termId.trim(), payload)
        : await createTerm(payload);
      setSavedTerm(term);
      setSuccess(updating ? 'Academic term updated successfully.' : 'Academic term created successfully.');
    } catch (error) {
      setMessage(getErrorMessage(error));
      const fieldErrors = {};
      for (const detail of error.response?.data?.details ?? []) {
        fieldErrors[detail.path] = detail.message;
      }
      setErrors(fieldErrors);
    } finally {
      setSubmitting(false);
    }
  }

  // Render each selected input with an accessible update toggle and validation feedback.
  function renderField(field) {
    const enabled = !updating || Boolean(selected[field.name]);
    const isSeason = field.name === 'season';
    const isDate = !isSeason && field.name !== 'academicYear';
    return (
      <Box key={field.name}>
        {updating && (
          <FormControlLabel
            control={<Checkbox name={field.name} checked={enabled} onChange={toggleField} disabled={submitting} />}
            label={`Update ${field.label.toLowerCase()}`}
          />
        )}
        <TextField
          id={`term-${field.name}`}
          name={field.name}
          label={field.label}
          value={values[field.name]}
          onChange={changeField}
          select={isSeason}
          fullWidth
          required={enabled}
          disabled={!enabled || submitting}
          error={Boolean(errors[field.name])}
          helperText={errors[field.name] || field.hint || (isDate ? 'ISO timestamp with timezone, including seconds if needed' : 'Choose a season')}
          placeholder={isDate ? '2026-10-04T23:59:59+03:00' : undefined}
          slotProps={{ inputLabel: { shrink: true } }}
        >
          {isSeason && TERM_SEASONS.map(
            // Display backend-supported seasons without mock academic records.
            (season) => <MenuItem key={season} value={season}>{season}</MenuItem>,
          )}
        </TextField>
      </Box>
    );
  }

  // Display the complete server-confirmed field values as returned UTC instants.
  function renderSavedField(field) {
    return (
      <Box key={field.name} sx={{ minWidth: 0 }}>
        <Typography component="dt" variant="body2" color="text.secondary">{field.label}</Typography>
        <Typography component="dd" sx={{ m: 0, overflowWrap: 'anywhere' }}>{savedTerm[field.name]}</Typography>
      </Box>
    );
  }

  return (
    <Stack spacing={3} sx={{ maxWidth: 1100, mx: 'auto' }}>
      <Box>
        <Typography variant="h4" component="h1" gutterBottom>Academic terms</Typography>
        <Typography color="text.secondary">Create terms and maintain registration and advising dates.</Typography>
      </Box>
      <Paper sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 3 }}>
          <Button variant={!updating ? 'contained' : 'outlined'} aria-pressed={!updating} disabled={submitting}
            onClick={
              // Switch to the complete creation form.
              () => changeMode('create')
            }>Create term</Button>
          <Button variant={updating ? 'contained' : 'outlined'} aria-pressed={updating} disabled={submitting}
            onClick={
              // Switch to an explicit partial update.
              () => changeMode('update')
            }>Update term</Button>
        </Stack>
        <Typography variant="h6" component="h2" gutterBottom>{updating ? 'Update an existing term' : 'Create an academic term'}</Typography>
        {updating && <Typography sx={{ mb: 2 }} color="text.secondary">Enter an existing term ID, then select the fields to change. Unselected fields remain unchanged. You can also edit the last saved term below.</Typography>}
        <Alert severity="info" sx={{ mb: 3 }}>
          Use full ISO timestamps with an explicit timezone: for example, 2026-10-04T23:59:59+03:00 or 2026-10-04T20:59:59Z.
          Choose the offset applicable on that date; no timezone conversion is applied to your input.
          Saved dates are returned in UTC (Z). Administrators may revise expired deadlines.
          Affected advising and whole-schedule-swap actions must be blocked strictly after their applicable deadline.
        </Alert>
        <Box component="form" onSubmit={handleSubmit} noValidate aria-busy={submitting}>
          <Stack spacing={3}>
            <Box aria-live="polite">
              {message && <Alert severity="error">{message}</Alert>}
              {success && <Alert severity="success">{success}</Alert>}
            </Box>
            {updating && <TextField id="term-id" label="Term ID" value={termId} onChange={changeTermId} required fullWidth disabled={submitting}
              error={Boolean(errors.termId)} helperText={errors.termId || 'The 24-character ID returned when the term was created.'} />}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 3 }}>
              {TERM_FIELDS.map(renderField)}
            </Box>
            <Button type="submit" variant="contained" disabled={submitting} sx={{ alignSelf: 'flex-start' }}
              startIcon={submitting ? <CircularProgress size={18} color="inherit" /> : undefined}>
              {submitting ? 'Saving...' : updating ? 'Save selected changes' : 'Create academic term'}
            </Button>
          </Stack>
        </Box>
      </Paper>
      {savedTerm && <Paper component="section" aria-labelledby="saved-term-heading" sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h6" component="h2" id="saved-term-heading">Last saved term</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Server-confirmed result from your latest successful save. Keep the term ID for future updates.</Typography>
        <Typography sx={{ mb: 3, overflowWrap: 'anywhere' }}>Term ID: {savedTerm._id}</Typography>
        <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
          {TERM_FIELDS.map(renderSavedField)}
        </Box>
        <Button variant="outlined" onClick={editSavedTerm} disabled={submitting} sx={{ mt: 3 }}>Edit this term</Button>
      </Paper>}
    </Stack>
  );
}
