import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { createTerm, getTerms, updateTerm } from '../../api/terms';
import { getErrorMessage } from '../../api/http';
import { TERM_SEASONS } from '../../utils/constants';
import {
  emptyTermValues,
  TERM_FIELDS,
  toIsoTermDate,
  toLocalTermDate,
  validateTermPayload,
} from '../../utils/terms';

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
  const [terms, setTerms] = useState([]);
  const [loadingTerms, setLoadingTerms] = useState(true);
  const [listError, setListError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [originalTerm, setOriginalTerm] = useState(null);
  const [copyMessage, setCopyMessage] = useState('');
  const locallySavedTerms = useRef(new Map());
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const updating = mode === 'update';

  // Fetch all available terms and ignore responses after leaving the page or retrying.
  useEffect(() => {
    let active = true;
    getTerms().then(
      // Preserve a just-saved record if it is not yet present in the list response.
      (loadedTerms) => {
        if (!active) return;
        const recent = [...locallySavedTerms.current.values()].reverse();
        setTerms([
          ...recent,
          ...loadedTerms.filter((term) => !locallySavedTerms.current.has(term._id)),
        ]);
        setLoadingTerms(false);
      },
      // Keep creation available while clearly reporting a failed term lookup.
      (error) => {
        if (!active) return;
        setListError(getErrorMessage(error));
        setLoadingTerms(false);
      },
    );
    // Cancel state updates from an obsolete load.
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  // Retry discovery without losing drafts or allowing updates during the request.
  function retryTerms() {
    setLoadingTerms(true);
    setListError('');
    setLoadAttempt(loadAttempt + 1);
  }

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

  // Prefill the chosen server record and retain original instants during DST overlaps.
  function selectTerm(term) {
    const nextValues = emptyTermValues();
    for (const field of TERM_FIELDS) {
      nextValues[field.name] =
        field.name === 'academicYear' || field.name === 'season'
          ? (term[field.name] ?? '')
          : toLocalTermDate(term[field.name]);
    }
    setValues(nextValues);
    setTermId(term._id);
    setOriginalTerm(term);
    setSelected({});
    setCopyMessage('');
    setErrors({});
    setMessage('');
    setSuccess('');
  }

  // Prepare an update from the complete server response.
  function editSavedTerm() {
    selectTerm(savedTerm);
    changeMode('update');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Copy the visible identifier and provide a manual selection fallback if unavailable.
  async function copyTermId() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(termId);
      setCopyMessage('Term ID copied.');
    } catch {
      document.getElementById('term-id')?.select();
      setCopyMessage('Copy unavailable. The term ID is selected; use your copy shortcut.');
    }
  }

  // Submit a complete creation or only selected updates and display server validation details.
  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    const payload = {};
    const pickerErrors = {};
    for (const field of TERM_FIELDS) {
      if (updating && !selected[field.name]) continue;
      const value = values[field.name].trim();
      if (field.name === 'academicYear' || field.name === 'season') payload[field.name] = value;
      else {
        try {
          payload[field.name] = toIsoTermDate(value, originalTerm?.[field.name]);
        } catch (error) {
          pickerErrors[field.name] = error.message;
        }
      }
    }
    const nextErrors = {
      ...validateTermPayload(
        payload,
        updating ? termId : undefined,
        updating ? originalTerm : undefined,
      ),
      ...pickerErrors,
    };
    setErrors(nextErrors);
    setMessage('');
    setSuccess('');
    if (Object.keys(nextErrors).length) {
      setMessage(nextErrors.form || 'Check the highlighted fields before saving.');
      return;
    }
    setSubmitting(true);
    try {
      const term = updating ? await updateTerm(termId.trim(), payload) : await createTerm(payload);
      setSavedTerm(term);
      locallySavedTerms.current.delete(term._id);
      locallySavedTerms.current.set(term._id, term);
      setTerms((current) => [term, ...current.filter((item) => item._id !== term._id)]);
      if (updating) {
        const previousSelection = selected;
        selectTerm(term);
        setSelected(previousSelection);
      }
      setSuccess(
        updating ? 'Academic term updated successfully.' : 'Academic term created successfully.',
      );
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
    const enabled = !updating || (Boolean(termId) && Boolean(selected[field.name]));
    const isSeason = field.name === 'season';
    const isDate = !isSeason && field.name !== 'academicYear';
    return (
      <Box key={field.name}>
        {updating && (
          <FormControlLabel
            control={
              <Checkbox
                name={field.name}
                checked={enabled}
                onChange={toggleField}
                disabled={submitting || !termId || loadingTerms || Boolean(listError)}
              />
            }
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
          type={isDate ? 'datetime-local' : undefined}
          fullWidth
          required={enabled}
          disabled={!enabled || submitting || (updating && (loadingTerms || Boolean(listError)))}
          error={Boolean(errors[field.name])}
          helperText={
            errors[field.name] ||
            field.hint ||
            (isDate
              ? `Local time (${timezone}); sent automatically as UTC ISO.`
              : 'Choose a season')
          }
          slotProps={{ inputLabel: { shrink: true }, htmlInput: isDate ? { step: 0.001 } : {} }}
        >
          {isSeason &&
            TERM_SEASONS.map(
              // Display backend-supported seasons without mock academic records.
              (season) => (
                <MenuItem key={season} value={season}>
                  {season}
                </MenuItem>
              ),
            )}
        </TextField>
      </Box>
    );
  }

  // Display the complete server-confirmed field values as returned UTC instants.
  function renderSavedField(field) {
    return (
      <Box key={field.name} sx={{ minWidth: 0 }}>
        <Typography component="dt" variant="body2" color="text.secondary">
          {field.label}
        </Typography>
        <Typography component="dd" sx={{ m: 0, overflowWrap: 'anywhere' }}>
          {savedTerm[field.name]}
        </Typography>
      </Box>
    );
  }

  return (
    <Stack spacing={3} sx={{ maxWidth: 1100, mx: 'auto' }}>
      <Box>
        <Typography variant="h4" component="h1" gutterBottom>
          Academic terms
        </Typography>
        <Typography color="text.secondary">
          Create terms and maintain registration and advising dates.
        </Typography>
      </Box>
      <Paper sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 3 }}>
          <Button
            variant={!updating ? 'contained' : 'outlined'}
            aria-pressed={!updating}
            disabled={submitting}
            onClick={
              // Switch to the complete creation form.
              () => changeMode('create')
            }
          >
            Create term
          </Button>
          <Button
            variant={updating ? 'contained' : 'outlined'}
            aria-pressed={updating}
            disabled={submitting}
            onClick={
              // Switch to an explicit partial update.
              () => changeMode('update')
            }
          >
            Update term
          </Button>
        </Stack>
        <Typography variant="h6" component="h2" gutterBottom>
          {updating ? 'Update an existing term' : 'Create an academic term'}
        </Typography>
        <Typography sx={{ mb: 2 }} color="text.secondary">
          Date and time pickers use your browser timezone: {timezone}. During a repeated
          daylight-saving hour, a newly chosen time uses its first occurrence; unchanged loaded
          dates keep their original instant.
        </Typography>
        {updating && (
          <Typography sx={{ mb: 2 }} color="text.secondary">
            Choose a term, then select the fields to change. Unselected fields remain unchanged.
          </Typography>
        )}

        <Box component="form" onSubmit={handleSubmit} noValidate aria-busy={submitting}>
          <Stack spacing={3}>
            <Box aria-live="polite">
              {message && <Alert severity="error">{message}</Alert>}
              {success && <Alert severity="success">{success}</Alert>}
            </Box>
            {updating && (
              <Stack spacing={2}>
                {loadingTerms && <Typography role="status">Loading academic terms...</Typography>}
                {listError && (
                  <Alert
                    severity="error"
                    action={
                      <Button color="inherit" onClick={retryTerms}>
                        Retry
                      </Button>
                    }
                  >
                    Could not load terms: {listError}
                  </Alert>
                )}
                {!loadingTerms && !listError && !terms.length && (
                  <Alert severity="info">No academic terms yet. Create a term first.</Alert>
                )}
                <TextField
                  select
                  label="Select academic term"
                  value={termId}
                  fullWidth
                  disabled={submitting || loadingTerms || Boolean(listError) || !terms.length}
                  error={Boolean(errors.termId)}
                  helperText={
                    errors.termId
                      ? 'Choose an academic term to update.'
                      : 'All created academic terms are loaded automatically.'
                  }
                  onChange={(event) =>
                    selectTerm(terms.find((term) => term._id === event.target.value))
                  }
                >
                  {terms.map((term) => (
                    <MenuItem key={term._id} value={term._id}>
                      {term.academicYear} - {term.season}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  id="term-id"
                  label="Term ID"
                  value={termId}
                  fullWidth
                  slotProps={{ input: { readOnly: true } }}
                  helperText="24-character identifier of the selected term."
                />
                <Button variant="outlined" onClick={copyTermId} disabled={!termId}>
                  Copy term ID
                </Button>
                {copyMessage && <Typography role="status">{copyMessage}</Typography>}
              </Stack>
            )}
            <Box
              sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 3 }}
            >
              {TERM_FIELDS.map(renderField)}
            </Box>
            <Button
              type="submit"
              variant="contained"
              disabled={submitting || (updating && (!termId || loadingTerms || Boolean(listError)))}
              sx={{ alignSelf: 'flex-start' }}
              startIcon={submitting ? <CircularProgress size={18} color="inherit" /> : undefined}
            >
              {submitting
                ? 'Saving...'
                : updating
                  ? 'Save selected changes'
                  : 'Create academic term'}
            </Button>
          </Stack>
        </Box>
      </Paper>
      {savedTerm && (
        <Paper
          component="section"
          aria-labelledby="saved-term-heading"
          sx={{ p: { xs: 2, sm: 3 } }}
        >
          <Typography variant="h6" component="h2" id="saved-term-heading">
            Last saved term
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Server-confirmed result from your latest successful save. Keep the term ID for future
            updates.
          </Typography>
          <Typography sx={{ mb: 3, overflowWrap: 'anywhere' }}>Term ID: {savedTerm._id}</Typography>
          <Box
            component="dl"
            sx={{
              m: 0,
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
              gap: 2,
            }}
          >
            {TERM_FIELDS.map(renderSavedField)}
          </Box>
          <Button variant="outlined" onClick={editSavedTerm} disabled={submitting} sx={{ mt: 3 }}>
            Edit this term
          </Button>
        </Paper>
      )}
    </Stack>
  );
}
