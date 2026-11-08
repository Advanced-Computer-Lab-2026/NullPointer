import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormHelperText,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { createCourse, getAllCourses, getCourse, updateCourse } from '../../api/courses';
import { getErrorMessage } from '../../api/http';
import { COURSE_TYPES, MAJOR_CODES, SEASONS } from '../../utils/constants';
import { getFieldErrors } from '../../utils/formErrors';

const SEMESTERS = Array.from({ length: 10 }, (_, i) => i + 1);
const FIELD_KEYS = [
  'code',
  'name',
  'creditHours',
  'lectureHours',
  'tutorialHours',
  'labHours',
  'type',
  'majors',
  'recommendedSemesters',
  'offeringSeasons',
  'prerequisites',
];
const HOUR_KEYS = ['lectureHours', 'tutorialHours', 'labHours'];

const emptyForm = {
  code: '',
  name: '',
  creditHours: '',
  lectureHours: '',
  tutorialHours: '',
  labHours: '',
  type: '',
  majors: [],
  semesters: {}, // { CSEN: '7' } one recommended semester per selected major
  offeringSeasons: [],
  prerequisites: [],
};

const toForm = (course) => ({
  code: course.code,
  name: course.name,
  creditHours: String(course.creditHours),
  lectureHours: String(course.lectureHours),
  tutorialHours: String(course.tutorialHours),
  labHours: String(course.labHours),
  type: course.type,
  majors: course.majors,
  semesters: Object.fromEntries(
    course.recommendedSemesters.map((s) => [s.major, String(s.semester)]),
  ),
  offeringSeasons: course.offeringSeasons,
  prerequisites: course.prerequisites,
});

// [{ major, semester }] for every selected major whose row has a semester from 1 to 10. Only these ever get sent.
const toSemesterList = (form) =>
  form.majors
    .map((major) => ({ major, semester: Number(form.semesters[major]) }))
    .filter(({ semester }) => Number.isInteger(semester) && semester >= 1 && semester <= 10);

const sameSet = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// Only what the administrator changed, so PATCH never touches anything else. The code is sent only when it was edited.
function getChanges(form, original) {
  const changes = {};
  if (form.code.trim() !== original.code) changes.code = form.code.trim();
  if (form.name.trim() !== original.name) changes.name = form.name.trim();
  if (form.creditHours !== '' && Number(form.creditHours) !== original.creditHours) {
    changes.creditHours = Number(form.creditHours);
  }
  for (const key of HOUR_KEYS) {
    if (Number(form[key] || 0) !== original[key]) changes[key] = Number(form[key] || 0);
  }
  if (form.type !== original.type) changes.type = form.type;
  if (!sameSet(form.offeringSeasons, original.offeringSeasons))
    changes.offeringSeasons = form.offeringSeasons;
  if (!sameSet(form.prerequisites, original.prerequisites))
    changes.prerequisites = form.prerequisites;

  const semesters = toSemesterList(form);
  const originalSemesters = original.recommendedSemesters.map((s) => `${s.major}:${s.semester}`);
  const semestersChanged = !sameSet(
    semesters.map((s) => `${s.major}:${s.semester}`),
    originalSemesters,
  );
  const majorsChanged = !sameSet(form.majors, original.majors);
  if (majorsChanged) changes.majors = form.majors;
  // The server checks the semesters against the majors, so they travel together.
  if (majorsChanged || semestersChanged) changes.recommendedSemesters = semesters;
  return changes;
}

function getCreateBody(form) {
  const body = {
    code: form.code.trim(),
    name: form.name.trim(),
    creditHours: Number(form.creditHours),
    type: form.type,
    majors: form.majors,
    recommendedSemesters: toSemesterList(form),
    offeringSeasons: form.offeringSeasons,
    prerequisites: form.prerequisites,
  };
  for (const key of HOUR_KEYS) body[key] = Number(form[key]);
  return body;
}

const isNonNegative = (value) => Number.isFinite(Number(value)) && Number(value) >= 0;

// Light checks for obviously missing values. The server stays the authority for every other rule.
function getMissingErrors(form) {
  const errors = {};
  if (!form.code.trim()) errors.code = 'Code is required';
  if (!form.name.trim()) errors.name = 'Name is required';
  if (form.creditHours === '') errors.creditHours = 'Credit hours are required';
  else if (!(Number(form.creditHours) >= 1)) errors.creditHours = 'Credit hours must be at least 1';
  for (const key of HOUR_KEYS) {
    if (form[key] === '') errors[key] = `${key.replace('Hours', ' hours')} are required`;
    else if (!isNonNegative(form[key])) errors[key] = 'Hours must be 0 or more';
  }
  if (
    !errors.creditHours &&
    HOUR_KEYS.every((key) => !errors[key]) &&
    Math.abs(
      Number(form.creditHours) - HOUR_KEYS.reduce((total, key) => total + Number(form[key]), 0),
    ) >= 1e-9
  ) {
    errors.creditHours = 'Credit hours must equal lecture + tutorial + lab hours';
  }
  if (!form.type) errors.type = 'Type is required';
  if (!form.majors.length) errors.majors = 'Select at least one major';
  if (!form.offeringSeasons.length) errors.offeringSeasons = 'Select at least one season';
  const semesters = toSemesterList(form);
  if (!semesters.length)
    errors.recommendedSemesters = 'At least one recommended semester is required';
  else if (form.majors.some((major) => !semesters.some((entry) => entry.major === major))) {
    errors.recommendedSemesters = 'Every selected major needs a recommended semester';
  }
  return errors;
}

const renderChips = (selected) => (
  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
    {selected.map((value) => (
      <Chip key={value} label={value} size="small" />
    ))}
  </Box>
);

// REQ-18 (create, courseId = null) and REQ-20 (edit, courseId = the course). The course code can be changed.
export default function CourseFormDialog({ courseId, onClose, onSaved }) {
  const isEdit = Boolean(courseId);
  const [form, setForm] = useState(emptyForm);
  const [original, setOriginal] = useState(null);
  const [loading, setLoading] = useState(isEdit);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [codeOptions, setCodeOptions] = useState([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');

  // Edit mode: load the course to prefill the form.
  useEffect(() => {
    if (!courseId) return undefined;
    let cancelled = false;
    getCourse(courseId)
      .then((course) => {
        if (cancelled) return;
        setOriginal(course);
        setForm(toForm(course));
      })
      .catch((e) => {
        if (!cancelled) setFormError(getErrorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  // Prerequisite options: every existing course code.
  useEffect(() => {
    let cancelled = false;
    getAllCourses()
      .then((courses) => {
        if (!cancelled) setCodeOptions(courses.map((c) => c.code));
      })
      .catch((e) => {
        if (!cancelled) setOptionsError(getErrorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setOptionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const ownCode = original?.code;
  const prerequisiteOptions = useMemo(
    () =>
      [...new Set([...codeOptions, ...form.prerequisites])].filter(
        (code) => code !== ownCode && code !== form.code.trim(),
      ),
    [codeOptions, form.prerequisites, ownCode, form.code],
  );

  const changes = isEdit && original ? getChanges(form, original) : {};
  const hasChanges = Object.keys(changes).length > 0;

  // Number fields accept only digits and one decimal point, so letters and a minus sign can never be typed or pasted.
  const setNumber = (key) => (event) => {
    const { value } = event.target;
    if (/^\d*\.?\d*$/.test(value)) setForm((current) => ({ ...current, [key]: value }));
  };

  const setField = (key) => (event) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  const setMajors = (event) => {
    const value =
      typeof event.target.value === 'string' ? event.target.value.split(',') : event.target.value;
    const majors = MAJOR_CODES.filter((m) => value.includes(m));
    // A semester row belongs to a selected major: deselecting the major removes its row.
    setForm((current) => ({
      ...current,
      majors,
      semesters: Object.fromEntries(
        Object.entries(current.semesters).filter(([major]) => majors.includes(major)),
      ),
    }));
  };

  const setSemester = (major) => (event) =>
    setForm((current) => ({
      ...current,
      semesters: { ...current.semesters, [major]: event.target.value },
    }));

  const showServerError = (error) => {
    const fieldErrors = getFieldErrors(error);
    if (error.response?.status === 409) fieldErrors.code = getErrorMessage(error);
    const other = Object.entries(fieldErrors)
      .filter(([key]) => !FIELD_KEYS.includes(key))
      .map(([, message]) => message);
    setErrors(fieldErrors);
    if (other.length) setFormError(other.join('. '));
    else if (!Object.keys(fieldErrors).length) setFormError(getErrorMessage(error));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');
    const missing = getMissingErrors(form);
    setErrors(missing);
    if (Object.keys(missing).length) return;

    setSubmitting(true);
    try {
      if (isEdit) await updateCourse(courseId, changes);
      else await createCourse(getCreateBody(form));
      onSaved(isEdit ? 'Course updated' : 'Course created');
    } catch (e) {
      showServerError(e);
    } finally {
      setSubmitting(false);
    }
  };

  // Without the prerequisite list nothing can be picked: creating is blocked, editing is allowed only while the
  // prerequisites are untouched (so a course is never saved with a list built from a missing catalogue).
  const prerequisitesBlocked = Boolean(optionsError) && (!isEdit || Boolean(changes.prerequisites));
  const canSave =
    !loading && !submitting && !prerequisitesBlocked && (!isEdit || (original && hasChanges));

  return (
    <Dialog open onClose={submitting ? undefined : onClose} fullWidth maxWidth="md">
      <DialogTitle>{isEdit ? 'Edit course' : 'Add course'}</DialogTitle>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogContent dividers>
          {formError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {formError}
            </Alert>
          )}
          {optionsError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              The prerequisite list could not be loaded: {optionsError}
            </Alert>
          )}
          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
              <CircularProgress />
            </Box>
          ) : (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <TextField
                label="Code"
                required
                value={form.code}
                onChange={setField('code')}
                error={Boolean(errors.code)}
                helperText={
                  errors.code ||
                  (isEdit
                    ? 'Changing the code also updates every course that lists it as a prerequisite.'
                    : 'Format: CSEN 102 (letters, one space, 3-4 digits)')
                }
              />
              <TextField
                label="Name"
                required
                value={form.name}
                onChange={setField('name')}
                error={Boolean(errors.name)}
                helperText={errors.name}
              />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                {[
                  ['creditHours', 'Credit hours', true],
                  ['lectureHours', 'Lecture hours', true],
                  ['tutorialHours', 'Tutorial hours', true],
                  ['labHours', 'Lab hours', true],
                ].map(([key, label, required]) => (
                  <TextField
                    key={key}
                    label={label}
                    required={required}
                    fullWidth
                    value={form[key]}
                    onChange={setNumber(key)}
                    slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                    error={Boolean(errors[key])}
                    helperText={errors[key]}
                  />
                ))}
              </Stack>
              <TextField
                select
                label="Type"
                required
                value={form.type}
                onChange={setField('type')}
                error={Boolean(errors.type)}
                helperText={errors.type}
              >
                {COURSE_TYPES.map((type) => (
                  <MenuItem key={type} value={type} sx={{ textTransform: 'capitalize' }}>
                    {type}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Majors"
                required
                value={form.majors}
                onChange={setMajors}
                slotProps={{ select: { multiple: true, renderValue: renderChips } }}
                error={Boolean(errors.majors)}
                helperText={errors.majors}
              >
                {MAJOR_CODES.map((major) => (
                  <MenuItem key={major} value={major}>
                    <Checkbox checked={form.majors.includes(major)} />
                    <ListItemText primary={major} />
                  </MenuItem>
                ))}
              </TextField>

              <Box>
                <Typography variant="subtitle2" gutterBottom>
                  Recommended semester per major
                </Typography>
                {form.majors.length > 0 && (
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    {form.majors.map((major) => (
                      <TextField
                        key={major}
                        select
                        fullWidth
                        label={`${major} semester`}
                        value={form.semesters[major] ?? ''}
                        onChange={setSemester(major)}
                        slotProps={{ inputLabel: { shrink: true } }} // the label would overlap the selected "None"
                        error={Boolean(errors.recommendedSemesters)}
                      >
                        <MenuItem value="">
                          <em>None</em>
                        </MenuItem>
                        {SEMESTERS.map((semester) => (
                          <MenuItem key={semester} value={String(semester)}>
                            {semester}
                          </MenuItem>
                        ))}
                      </TextField>
                    ))}
                  </Stack>
                )}
                <FormHelperText error={Boolean(errors.recommendedSemesters)}>
                  {errors.recommendedSemesters ||
                    'Every course needs at least one recommended semester.'}
                </FormHelperText>
              </Box>

              <TextField
                select
                label="Offering seasons"
                required
                value={form.offeringSeasons}
                onChange={(event) => {
                  const value =
                    typeof event.target.value === 'string'
                      ? event.target.value.split(',')
                      : event.target.value;
                  setForm((current) => ({
                    ...current,
                    offeringSeasons: SEASONS.filter((s) => value.includes(s)),
                  }));
                }}
                slotProps={{ select: { multiple: true, renderValue: renderChips } }}
                error={Boolean(errors.offeringSeasons)}
                helperText={errors.offeringSeasons}
              >
                {SEASONS.map((season) => (
                  <MenuItem key={season} value={season}>
                    <Checkbox checked={form.offeringSeasons.includes(season)} />
                    <ListItemText primary={season} />
                  </MenuItem>
                ))}
              </TextField>
              <Autocomplete
                multiple
                options={prerequisiteOptions}
                loading={optionsLoading}
                disabled={optionsLoading || Boolean(optionsError)}
                value={form.prerequisites}
                onChange={(_event, value) =>
                  setForm((current) => ({ ...current, prerequisites: value }))
                }
                renderValue={(value, getItemProps) =>
                  value.map((code, index) => {
                    const { key, ...itemProps } = getItemProps({ index });
                    return <Chip key={key} label={code} size="small" {...itemProps} />;
                  })
                }
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Prerequisites (optional)"
                    error={Boolean(errors.prerequisites)}
                    helperText={errors.prerequisites}
                  />
                )}
              />
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={!canSave}
            startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : null}
          >
            {isEdit ? 'Save changes' : 'Create course'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
