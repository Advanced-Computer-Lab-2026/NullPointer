import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { getAllCourses } from '../api/courses';
import { createOffering } from '../api/offerings';
import { getErrorMessage } from '../api/http';
import { getTerms } from '../api/terms';
import {
  buildOfferingPayload,
  createOfferingDraft,
  createRow,
  createSlot,
  getOfferingFieldErrors,
  getOfferingServerFieldErrors,
  OFFERING_MAJORS,
  SLOT_DAYS,
  SLOT_TYPES,
} from '../utils/offerings';

const FIELD_GRID = {
  display: 'grid',
  gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
  gap: 2,
};

// Provide one consistently labelled controlled field and its local change handler.
function DraftField({
  label,
  value,
  onValue,
  options,
  type = 'text',
  fieldPath,
  fieldError,
  helperText,
  ...props
}) {
  // Pass only the entered value to the owning draft row.
  function handleChange(event) {
    onValue(event.target.value);
  }
  return (
    <TextField
      label={label}
      value={value}
      onChange={handleChange}
      select={Boolean(options)}
      type={type}
      required
      fullWidth
      data-error-path={fieldError ? fieldPath : undefined}
      error={Boolean(fieldError)}
      helperText={fieldError || helperText}
      {...props}
    >
      {/* Render only the real supported choices, with no fabricated record options. */}
      {options?.map((option) => {
        const optionValue = typeof option === 'string' ? option : option.value;
        const optionLabel = typeof option === 'string' ? option : option.label;
        return (
          <MenuItem key={optionValue} value={optionValue}>
            {optionLabel}
          </MenuItem>
        );
      })}
    </TextField>
  );
}

// Display the created server record and its authoritative slot capacity values.
function CreatedOffering({ result }) {
  const { offering } = result;
  return (
    <Paper
      component="section"
      aria-labelledby="created-heading"
      sx={{ p: { xs: 2, sm: 3 }, mb: 3 }}
    >
      <Typography id="created-heading" component="h2" variant="h6">
        Created offering
      </Typography>
      <Typography sx={{ mt: 1, overflowWrap: 'anywhere' }}>
        Catalogue course ID: {offering.course}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
        Offering ID: {offering._id} · Academic term ID: {offering.term}
      </Typography>
      <Chip
        sx={{ my: 2 }}
        label={offering.isPublished ? 'Published' : 'Unpublished'}
        color={offering.isPublished ? 'success' : 'default'}
      />
      <Typography>Instructors: {offering.instructors.join(', ')}</Typography>
      {/* Show persisted eligible groups, rather than a client-side capacity estimate. */}
      <Typography>
        Eligible groups:{' '}
        {offering.eligibleGroups
          .map((group) => `${group.major}, semester ${group.semester}`)
          .join('; ')}
      </Typography>
      <TableContainer sx={{ mt: 2 }}>
        <Table size="small" aria-label="Created slots and server-calculated capacities">
          <TableHead>
            <TableRow>
              <TableCell>Type / group</TableCell>
              <TableCell>Day / time</TableCell>
              <TableCell>Room</TableCell>
              <TableCell align="right">Maximum</TableCell>
              <TableCell align="right">Assigned</TableCell>
              <TableCell align="right">Remaining</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {/* Every returned lecture, tutorial and lab retains its server identifier and counts. */}
            {offering.slots.map((slot) => (
              <TableRow key={slot._id}>
                <TableCell>
                  {slot.type} / {slot.groupNumber}
                </TableCell>
                <TableCell>
                  {slot.day}
                  <br />
                  {slot.startTime}–{slot.endTime}
                </TableCell>
                <TableCell>{slot.room}</TableCell>
                <TableCell align="right">{slot.maxCapacity}</TableCell>
                <TableCell align="right">{slot.assignedCount}</TableCell>
                <TableCell align="right">{slot.remainingCapacity}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
}

// Let administrators create offering metadata and all groups in a single backend request.
export default function OfferingsPage() {
  const [draft, setDraft] = useState(createOfferingDraft);
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [lookupLoading, setLookupLoading] = useState(true);
  const [lookupError, setLookupError] = useState('');
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [details, setDetails] = useState([]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [result, setResult] = useState(null);
  const submissionLock = useRef(false);
  const feedbackRef = useRef(null);
  const formRef = useRef(null);
  const pendingErrorFocus = useRef(false);

  // Load selectable catalogue courses and academic terms through their existing APIs.
  useEffect(() => {
    let active = true;
    Promise.all([getAllCourses(), getTerms()])
      .then(([loadedCourses, loadedTerms]) => {
        if (!active) return;
        setCourses(loadedCourses);
        setTerms(loadedTerms);
      })
      .catch((requestError) => {
        if (active) setLookupError(getErrorMessage(requestError));
      })
      .finally(() => {
        if (active) setLookupLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lookupAttempt]);

  // Retry both reference lookups without changing the entered offering draft.
  function retryLookups() {
    setLookupLoading(true);
    setLookupError('');
    setLookupAttempt((attempt) => attempt + 1);
  }

  // Remove obsolete feedback while preserving errors on other untouched fields.
  function clearFieldErrors(prefix, relatedPath) {
    setError('');
    setDetails([]);
    // A removed row invalidates all later API indices in its collection.
    setFieldErrors((previous) =>
      Object.fromEntries(
        Object.entries(previous).filter(
          // Keep errors unrelated to the changed field or collection.
          ([path]) => path !== prefix && !path.startsWith(`${prefix}.`) && path !== relatedPath,
        ),
      ),
    );
  }

  // Share field error wiring without changing the controlled form values.
  function errorProps(path) {
    return { fieldPath: path, fieldError: fieldErrors[path], disabled: submitting };
  }

  // Follow visible form order, including accessible MUI select controls.
  function focusFirstError() {
    // React must render errors and re-enable the form before focusing a field.
    requestAnimationFrame(() => {
      const wrapper = formRef.current?.querySelector('[data-error-path]');
      const control = wrapper?.querySelector(
        '[role="combobox"], input:not([type="hidden"]), button',
      );
      control?.focus({ preventScroll: true });
      wrapper?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    });
  }

  // Schedule field focus only after React commits errors and removes disabled controls.
  useEffect(() => {
    if (pendingErrorFocus.current && !submitting) {
      pendingErrorFocus.current = false;
      focusFirstError();
    }
  }, [fieldErrors, submitting]);

  // Replace only one top-level draft property.
  function updateField(field, value) {
    clearFieldErrors(field);
    // Use the latest draft when React batches updates.
    setDraft((previous) => ({ ...previous, [field]: value }));
  }

  // Update a stable dynamic row without relying on its current array index.
  function updateRow(collection, key, field, value) {
    // Match the currently displayed index before clearing this row's error.
    const index = draft[collection].findIndex((row) => row.key === key);
    const path =
      collection === 'instructors' ? `${collection}.${index}` : `${collection}.${index}.${field}`;
    clearFieldErrors(
      path,
      collection === 'slots' && field === 'startTime' ? `slots.${index}.endTime` : undefined,
    );
    // Keep unaffected rows unchanged.
    setDraft((previous) => ({
      ...previous,
      [collection]: previous[collection].map(
        // Replace the specified field on the matching row.
        (row) => (row.key === key ? { ...row, [field]: value } : row),
      ),
    }));
  }

  // Append a new empty instructor, eligible group or slot.
  function addRow(collection, row) {
    // Append against the latest state to avoid losing quick successive additions.
    setDraft((previous) => ({ ...previous, [collection]: [...previous[collection], row] }));
  }

  // Remove the selected optional row; the form retains at least one row per collection.
  function removeRow(collection, key) {
    clearFieldErrors(collection);
    // Filter by a stable identifier, not by editable group numbers.
    setDraft((previous) => ({
      ...previous,
      [collection]: previous[collection].filter(
        // Retain all rows except the requested row.
        (row) => row.key !== key,
      ),
    }));
  }

  // Focus feedback so keyboard and screen-reader users can discover the request result.
  function focusFeedback() {
    // Wait for React to render the updated feedback element.
    requestAnimationFrame(() => feedbackRef.current?.focus());
  }

  // Validate and submit once, retaining user input when the server rejects a request.
  async function handleSubmit(event) {
    event.preventDefault();
    if (submissionLock.current) return;
    setError('');
    setDetails([]);
    const validationErrors = getOfferingFieldErrors(draft);
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length) {
      pendingErrorFocus.current = true;
      setError('Correct the highlighted fields.');
      return;
    }
    const submitted = buildOfferingPayload(draft);
    submissionLock.current = true;
    setSubmitting(true);
    let hasFieldErrors = false;
    try {
      const offering = await createOffering(submitted);
      setResult({ offering });
      setDraft(createOfferingDraft());
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      setDetails(
        Array.isArray(requestError.response?.data?.details)
          ? requestError.response.data.details
          : [],
      );
      const serverErrors = getOfferingServerFieldErrors(requestError, draft);
      hasFieldErrors = Object.keys(serverErrors).length > 0;
      pendingErrorFocus.current = hasFieldErrors;
      setFieldErrors(serverErrors);
    } finally {
      submissionLock.current = false;
      setSubmitting(false);
      if (!hasFieldErrors) focusFeedback();
    }
  }

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto', minWidth: 0 }}>
      <Typography component="h1" variant="h4" gutterBottom>
        Create a course offering
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Set the course, academic term, instructors and eligible students, then add its teaching
        groups.
      </Typography>
      <Box ref={feedbackRef} tabIndex={-1} aria-live="polite" sx={{ outline: 'none' }}>
        {error && (
          <Alert severity="error" sx={{ mb: 3 }}>
            {error}
            {/* Expose actionable server validation paths without hiding its main message. */}
            {details.map((detail, index) => (
              <Typography variant="body2" key={`${detail.path}-${index}`}>
                {detail.path}: {detail.message}
              </Typography>
            ))}
          </Alert>
        )}
        {result && !error && (
          <Alert severity="success" sx={{ mb: 3 }}>
            Course offering created successfully.
          </Alert>
        )}
      </Box>
      {result && <CreatedOffering result={result} />}
      {lookupError && (
        <Alert
          severity="error"
          sx={{ mb: 3 }}
          action={
            <Button color="inherit" onClick={retryLookups}>
              Retry
            </Button>
          }
        >
          Could not load courses and academic terms: {lookupError}
        </Alert>
      )}
      {lookupLoading && (
        <Typography role="status" sx={{ mb: 2 }}>
          Loading courses and academic terms...
        </Typography>
      )}
      <Paper
        component="form"
        ref={formRef}
        noValidate
        onSubmit={handleSubmit}
        sx={{ p: { xs: 2, sm: 3 } }}
      >
        <Box component="fieldset" disabled={submitting} sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}>
          <Typography component="h2" variant="h6" sx={{ mb: 2 }}>
            Course and academic term
          </Typography>
          <Box sx={FIELD_GRID}>
            <DraftField
              label="Catalogue course"
              value={draft.course}
              options={courses.map((course) => ({
                value: course._id,
                label: `${course.code} - ${course.name}`,
              }))}
              {...errorProps('course')}
              disabled={submitting || lookupLoading || Boolean(lookupError) || !courses.length}
              // Reference an existing catalogue course rather than creating one with the offering.
              onValue={(value) => updateField('course', value)}
              helperText={
                lookupLoading
                  ? 'Loading catalogue courses...'
                  : 'Choose an existing catalogue course.'
              }
            />
            <DraftField
              label="Academic term"
              value={draft.term}
              options={terms.map((term) => ({
                value: term._id,
                label: `${term.academicYear} - ${term.season}`,
              }))}
              {...errorProps('term')}
              disabled={submitting || lookupLoading || Boolean(lookupError) || !terms.length}
              // The current backend accepts an existing term identifier.
              onValue={(value) => updateField('term', value)}
              helperText={
                lookupLoading ? 'Loading academic terms...' : 'Choose an existing academic term.'
              }
            />
            <Box data-error-path={fieldErrors.isPublished ? 'isPublished' : undefined}>
              <FormControlLabel
                control={
                  <Switch
                    checked={draft.isPublished}
                    disabled={submitting}
                    slotProps={{
                      input: {
                        'aria-invalid': Boolean(fieldErrors.isPublished),
                        'aria-describedby': fieldErrors.isPublished
                          ? 'publication-error'
                          : undefined,
                      },
                    }}
                    // Submit publication as an explicit boolean.
                    onChange={(event) => updateField('isPublished', event.target.checked)}
                  />
                }
                label="Publish offering"
              />
              <Typography variant="body2" color="text.secondary">
                Only published offerings can be scheduled in their selected term.
              </Typography>
              {fieldErrors.isPublished && (
                <Typography id="publication-error" variant="body2" color="error">
                  {fieldErrors.isPublished}
                </Typography>
              )}
            </Box>
          </Box>
          <Divider sx={{ my: 3 }} />
          <Typography component="h2" variant="h6" sx={{ mb: 2 }}>
            Instructors
          </Typography>
          <Stack spacing={2}>
            {/* Each instructor is editable independently under the approved name-based contract. */}
            {draft.instructors.map((row, index) => (
              <Stack key={row.key} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <DraftField
                  label={`Instructor ${index + 1} name`}
                  value={row.name}
                  {...errorProps(`instructors.${index}`)}
                  // Edit the specified instructor row.
                  onValue={(value) => updateRow('instructors', row.key, 'name', value)}
                />
                <Button
                  disabled={draft.instructors.length === 1}
                  aria-label={`Remove instructor ${index + 1}`}
                  // Remove this instructor without altering other names.
                  onClick={() => removeRow('instructors', row.key)}
                >
                  Remove
                </Button>
              </Stack>
            ))}
          </Stack>
          <Button
            sx={{ mt: 1 }}
            // Add a blank instructor row.
            onClick={() => addRow('instructors', createRow({ name: '' }))}
          >
            Add instructor
          </Button>
          <Divider sx={{ my: 3 }} />
          <Typography component="h2" variant="h6" sx={{ mb: 2 }}>
            Eligible major / semester groups
          </Typography>
          <Stack spacing={2}>
            {/* Eligible groups follow the supported CS and DMET server values. */}
            {draft.eligibleGroups.map((row, index) => (
              <Box key={row.key} sx={FIELD_GRID}>
                <DraftField
                  label={`Eligible group ${index + 1} major`}
                  value={row.major}
                  options={OFFERING_MAJORS}
                  {...errorProps(`eligibleGroups.${index}.major`)}
                  // Update this group's major.
                  onValue={(value) => updateRow('eligibleGroups', row.key, 'major', value)}
                />
                <DraftField
                  label={`Eligible group ${index + 1} semester`}
                  value={row.semester}
                  type="number"
                  {...errorProps(`eligibleGroups.${index}.semester`)}
                  slotProps={{ htmlInput: { min: 1, max: 12, step: 1 } }}
                  // Update this group's semester.
                  onValue={(value) => updateRow('eligibleGroups', row.key, 'semester', value)}
                />
                <Button
                  disabled={draft.eligibleGroups.length === 1}
                  aria-label={`Remove eligible group ${index + 1}`}
                  // Remove this eligible group.
                  onClick={() => removeRow('eligibleGroups', row.key)}
                >
                  Remove group
                </Button>
              </Box>
            ))}
          </Stack>
          <Button
            sx={{ mt: 1 }}
            // Add an empty eligible group rather than choosing student eligibility automatically.
            onClick={() => addRow('eligibleGroups', createRow({ major: '', semester: '' }))}
          >
            Add eligible group
          </Button>
          <Divider sx={{ my: 3 }} />
          <Typography component="h2" variant="h6">
            Lecture, tutorial and lab slots
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            Add the lecture, tutorial or lab groups delivered for this offering. Assigned students
            and remaining seats are calculated by the system after creation.
          </Typography>
          <Stack spacing={2}>
            {/* Render every dynamic slot with all writable timetable and capacity fields. */}
            {draft.slots.map((slot, index) => (
              <Paper key={slot.key} variant="outlined" sx={{ p: 2 }}>
                <Typography component="h3" variant="subtitle1" sx={{ mb: 2 }}>
                  Slot {index + 1}
                </Typography>
                <Box sx={FIELD_GRID}>
                  {/* Field metadata keeps the identical slot input shapes concise and consistent. */}
                  {[
                    { field: 'type', label: 'Type', options: SLOT_TYPES },
                    { field: 'groupNumber', label: 'Group number', type: 'number' },
                    { field: 'day', label: 'Day', options: SLOT_DAYS },
                    { field: 'room', label: 'Room' },
                    { field: 'startTime', label: 'Start time', type: 'time' },
                    { field: 'endTime', label: 'End time', type: 'time' },
                    { field: 'maxCapacity', label: 'Maximum capacity', type: 'number' },
                  ].map(({ field, label, type, options }) => (
                    <DraftField
                      key={field}
                      label={`${label} (slot ${index + 1})`}
                      {...errorProps(`slots.${index}.${field}`)}
                      value={slot[field]}
                      type={type}
                      options={options}
                      slotProps={{
                        inputLabel: { shrink: true },
                        htmlInput:
                          type === 'number'
                            ? { min: 1, step: 1 }
                            : type === 'time'
                              ? { step: 60 }
                              : {},
                      }}
                      // Update only this slot's chosen field.
                      onValue={(value) => updateRow('slots', slot.key, field, value)}
                    />
                  ))}
                </Box>
                <Button
                  sx={{ mt: 1 }}
                  disabled={draft.slots.length === 1}
                  aria-label={`Remove slot ${index + 1}`}
                  // Remove a slot while retaining at least one teaching group.
                  onClick={() => removeRow('slots', slot.key)}
                >
                  Remove slot
                </Button>
              </Paper>
            ))}
          </Stack>
          <Stack direction="row" sx={{ my: 2, flexWrap: 'wrap', gap: 1 }}>
            {/* Allow all approved lecture/tutorial/lab configurations. */}
            {SLOT_TYPES.map((type) => (
              <Button
                key={type}
                variant="outlined"
                // Start another blank slot of the requested type.
                onClick={() => addRow('slots', createSlot(type))}
              >
                Add {type}
              </Button>
            ))}
          </Stack>
          <Button
            type="submit"
            variant="contained"
            disabled={submitting}
            startIcon={submitting ? <CircularProgress size={18} color="inherit" /> : null}
          >
            {submitting ? 'Creating offering...' : 'Create offering'}
          </Button>
        </Box>
      </Paper>
    </Box>
  );
}
