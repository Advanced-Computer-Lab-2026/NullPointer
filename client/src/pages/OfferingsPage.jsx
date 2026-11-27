import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined';
import { Button, FormControlLabel, MenuItem, Stack, Switch, TextField } from '@mui/material';
import { useEffect, useState } from 'react';
import { getAllCourses } from '../api/courses';
import { getErrorMessage } from '../api/http';
import { createOffering } from '../api/offerings';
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
import {
  DataTable,
  DetailsList,
  ErrorState,
  FormActions,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../ui';
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';

// Server-calculated seats for each group of the offering that was just created.
const CREATED_SLOT_COLUMNS = [
  { key: 'type', header: 'Type' },
  { key: 'groupNumber', header: 'Group' },
  { key: 'day', header: 'Day' },
  { key: 'time', header: 'Time', render: (slot) => `${slot.startTime}–${slot.endTime}` },
  { key: 'room', header: 'Room' },
  { key: 'maxCapacity', header: 'Capacity', align: 'right' },
  { key: 'assignedCount', header: 'Assigned', align: 'right' },
  { key: 'remainingCapacity', header: 'Remaining', align: 'right' },
];

export default function OfferingsPage() {
  const notify = useNotify();
  const [draft, setDraft] = useState(createOfferingDraft);
  const [lookup, setLookup] = useState({ courses: [], terms: [], loading: true, error: '' });
  const [attempt, setAttempt] = useState(0);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([getAllCourses(), getTerms()])
      .then(
        ([courses, terms]) => active && setLookup({ courses, terms, loading: false, error: '' }),
      )
      .catch(
        (error) =>
          active &&
          setLookup({ courses: [], terms: [], loading: false, error: getErrorMessage(error) }),
      );
    return () => {
      active = false;
    };
  }, [attempt]);

  const update = (field, value) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };
  const updateRow = (collection, key, field, value) => {
    setDraft((current) => ({
      ...current,
      [collection]: current[collection].map((row) =>
        row.key === key ? { ...row, [field]: value } : row,
      ),
    }));
    setErrors({});
  };
  const addRow = (collection, value) =>
    setDraft((current) => ({ ...current, [collection]: [...current[collection], value] }));
  const removeRow = (collection, key) => {
    setDraft((current) => ({
      ...current,
      [collection]: current[collection].filter((row) => row.key !== key),
    }));
    setErrors({});
  };

  async function submit(event) {
    event.preventDefault();
    const nextErrors = getOfferingFieldErrors(draft);
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      setFormError('Could not create the offering. Check the highlighted fields.');
      return;
    }
    setSaving(true);
    setErrors({});
    setFormError('');
    try {
      const offering = await createOffering(buildOfferingPayload(draft));
      setSaved(offering);
      setDraft(createOfferingDraft());
      notify.success('Course offering created');
    } catch (error) {
      const fieldErrors = getOfferingServerFieldErrors(error, draft);
      setErrors(fieldErrors);
      setFormError(
        Object.keys(fieldErrors).length ? 'Check the highlighted fields.' : getErrorMessage(error),
      );
    } finally {
      setSaving(false);
    }
  }

  // The title stays on screen while the catalogue and terms load, so switching tabs does not look like a page reload.
  if (lookup.loading) {
    return (
      <PageContainer>
        <PageHeader
          title="Create course offering"
          description="Choose a catalogue course and term, then add the teaching groups students can be assigned to."
        />
        <LoadingState
          variant="sections"
          sections={[
            { kind: 'form', fields: 2, columns: 1 },
            { kind: 'form', fields: 3 },
          ]}
        />
      </PageContainer>
    );
  }
  if (lookup.error)
    return (
      <ErrorState
        title="Could not load offering details"
        message={lookup.error}
        onRetry={() => setAttempt((value) => value + 1)}
      />
    );

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Create course offering"
        description="Choose a catalogue course and term, then add the teaching groups students can be assigned to."
      />
      {saved && (
        <SectionCard icon={CheckCircleOutlinedIcon}
          title="Offering created"
          description="The system calculates assigned students and remaining capacity."
        >
          <Stack spacing={2}>
            <StatusChip
              status={saved.isPublished ? 'published' : 'draft'}
              label={saved.isPublished ? 'Published' : 'Unpublished'}
            />
            <DetailsList
              columns={3}
              items={[
                { label: 'Instructors', value: saved.instructors?.join(', ') },
                {
                  label: 'Eligible groups',
                  value: saved.eligibleGroups
                    ?.map((group) => `${group.major}, semester ${group.semester}`)
                    .join(' · '),
                },
                { label: 'Teaching groups', value: saved.slots?.length },
              ]}
            />
            <DataTable
              columns={CREATED_SLOT_COLUMNS}
              rows={saved.slots ?? []}
              emptyTitle="No teaching groups"
            />
          </Stack>
        </SectionCard>
      )}
      <form onSubmit={submit} noValidate>
        <Stack spacing={4}>
          {formError && (
            <InlineAlert severity="error" title="Could not save">
              {formError}
            </InlineAlert>
          )}
          <SectionCard step
            title="Course and term"
            description="A course must be published in its selected term before it can be scheduled."
          >
            <Stack spacing={2}>
              <TextField
                select
                required
                label="Catalogue course"
                value={draft.course}
                onChange={(event) => update('course', event.target.value)}
                error={!!errors.course}
                helperText={errors.course ?? 'Choose the course delivered by this offering.'}
                fullWidth
              >
                {lookup.courses.map((course) => (
                  <MenuItem key={course._id} value={course._id}>
                    {course.code} — {course.name}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                required
                label="Academic term"
                value={draft.term}
                onChange={(event) => update('term', event.target.value)}
                error={!!errors.term}
                helperText={errors.term ?? 'Choose the term in which the course is delivered.'}
                fullWidth
              >
                {lookup.terms.map((term) => (
                  <MenuItem key={term._id} value={term._id}>
                    {term.academicYear} — {term.season}
                  </MenuItem>
                ))}
              </TextField>
              <FormControlLabel
                control={
                  <Switch
                    checked={draft.isPublished}
                    onChange={(event) => update('isPublished', event.target.checked)}
                  />
                }
                label="Publish offering"
              />
            </Stack>
          </SectionCard>
          <SectionCard step
            title="Teaching team and eligible students"
            description="Add every instructor and major/semester group allowed to take this offering."
          >
            <Stack spacing={3}>
              <RowList
                rows={draft.instructors}
                errors={errors}
                label="Instructor"
                canRemove={draft.instructors.length > 1}
                onAdd={() => addRow('instructors', createRow({ name: '' }))}
                onRemove={(key) => removeRow('instructors', key)}
                render={(row, index) => (
                  <TextField
                    label={`Instructor ${index + 1}`}
                    required
                    value={row.name}
                    onChange={(event) =>
                      updateRow('instructors', row.key, 'name', event.target.value)
                    }
                    error={!!errors[`instructors.${index}`]}
                    helperText={errors[`instructors.${index}`]}
                    fullWidth
                  />
                )}
              />
              <RowList
                rows={draft.eligibleGroups}
                errors={errors}
                label="Eligible group"
                canRemove={draft.eligibleGroups.length > 1}
                onAdd={() => addRow('eligibleGroups', createRow({ major: '', semester: '' }))}
                onRemove={(key) => removeRow('eligibleGroups', key)}
                render={(row, index) => (
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ width: '100%' }}>
                    <TextField
                      select
                      label={`Major ${index + 1}`}
                      required
                      value={row.major}
                      onChange={(event) =>
                        updateRow('eligibleGroups', row.key, 'major', event.target.value)
                      }
                      error={!!errors[`eligibleGroups.${index}.major`]}
                      helperText={errors[`eligibleGroups.${index}.major`]}
                      fullWidth
                    >
                      {OFFERING_MAJORS.map((major) => (
                        <MenuItem key={major} value={major}>
                          {major}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField
                      label={`Semester ${index + 1}`}
                      required
                      type="number"
                      value={row.semester}
                      onChange={(event) =>
                        updateRow('eligibleGroups', row.key, 'semester', event.target.value)
                      }
                      error={!!errors[`eligibleGroups.${index}.semester`]}
                      helperText={errors[`eligibleGroups.${index}.semester`]}
                      slotProps={{ htmlInput: { min: 1, max: 12, step: 1 } }}
                      fullWidth
                    />
                  </Stack>
                )}
              />
            </Stack>
          </SectionCard>
          <SectionCard step title="Lecture, tutorial and lab groups">
            <Stack spacing={3}>
              <InlineAlert severity="info" title="Teaching group times and capacity">
                Pick each start and end time with the time picker. Assigned students and remaining
                capacity are calculated after creation.
              </InlineAlert>
              {draft.slots.map((slot, index) => (
                <SlotFields
                  key={slot.key}
                  slot={slot}
                  index={index}
                  errors={errors}
                  canRemove={draft.slots.length > 1}
                  onChange={(field, value) => updateRow('slots', slot.key, field, value)}
                  onRemove={() => removeRow('slots', slot.key)}
                />
              ))}
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                {SLOT_TYPES.map((type) => (
                  <Button
                    key={type}
                    type="button"
                    startIcon={<AddOutlinedIcon />}
                    onClick={() => addRow('slots', createSlot(type))}
                  >
                    Add {type}
                  </Button>
                ))}
              </Stack>
            </Stack>
          </SectionCard>
          <FormActions
            onCancel={() => {
              setDraft(createOfferingDraft());
              setErrors({});
              setFormError('');
            }}
            submitLabel="Create offering"
            loading={saving}
          />
        </Stack>
      </form>
    </PageContainer>
  );
}

function RowList({ rows, label, canRemove, onAdd, onRemove, render }) {
  return (
    <Stack spacing={1.5}>
      {rows.map((row, index) => (
        <Stack key={row.key} direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          {render(row, index)}
          <Button
            type="button"
            aria-label={`Remove ${label.toLowerCase()} ${index + 1}`}
            startIcon={<DeleteOutlinedIcon />}
            onClick={() => onRemove(row.key)}
            disabled={!canRemove}
          >
            Remove
          </Button>
        </Stack>
      ))}
      <Button
        type="button"
        startIcon={<AddOutlinedIcon />}
        onClick={onAdd}
        sx={{ alignSelf: 'flex-start' }}
      >
        Add {label.toLowerCase()}
      </Button>
    </Stack>
  );
}

function SlotFields({ slot, index, errors, canRemove, onChange, onRemove }) {
  const field = (name) => `slots.${index}.${name}`;
  return (
    <SectionCard icon={ScheduleOutlinedIcon}
      title={`${slot.type.charAt(0).toUpperCase() + slot.type.slice(1)} entry ${index + 1}`}
      actions={
        <Button
          type="button"
          aria-label={`Remove ${slot.type} entry ${index + 1}`}
          startIcon={<DeleteOutlinedIcon />}
          onClick={onRemove}
          disabled={!canRemove}
        >
          Remove
        </Button>
      }
    >
      <Stack spacing={2}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
          <TextField
            select
            label="Type"
            required
            value={slot.type}
            onChange={(event) => onChange('type', event.target.value)}
            error={!!errors[field('type')]}
            helperText={errors[field('type')]}
            fullWidth
          >
            {SLOT_TYPES.map((type) => (
              <MenuItem key={type} value={type}>
                {type}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Group number"
            required
            type="number"
            value={slot.groupNumber}
            onChange={(event) => onChange('groupNumber', event.target.value)}
            error={!!errors[field('groupNumber')]}
            helperText={errors[field('groupNumber')]}
            slotProps={{ htmlInput: { min: 1, step: 1 } }}
            fullWidth
          />
          <TextField
            select
            label="Day"
            required
            value={slot.day}
            onChange={(event) => onChange('day', event.target.value)}
            error={!!errors[field('day')]}
            helperText={errors[field('day')]}
            fullWidth
          >
            {SLOT_DAYS.map((day) => (
              <MenuItem key={day} value={day}>
                {day}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
          <TextField
            label="Start time"
            required
            type="time"
            value={slot.startTime}
            onChange={(event) => onChange('startTime', event.target.value)}
            error={!!errors[field('startTime')]}
            helperText={errors[field('startTime')]}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 60 } }}
            fullWidth
          />
          <TextField
            label="End time"
            required
            type="time"
            value={slot.endTime}
            onChange={(event) => onChange('endTime', event.target.value)}
            error={!!errors[field('endTime')]}
            helperText={errors[field('endTime')]}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 60 } }}
            fullWidth
          />
          <TextField
            label="Room"
            required
            value={slot.room}
            onChange={(event) => onChange('room', event.target.value)}
            error={!!errors[field('room')]}
            helperText={errors[field('room')]}
            fullWidth
          />
          <TextField
            label="Maximum capacity"
            required
            type="number"
            value={slot.maxCapacity}
            onChange={(event) => onChange('maxCapacity', event.target.value)}
            error={!!errors[field('maxCapacity')]}
            helperText={errors[field('maxCapacity')]}
            slotProps={{ htmlInput: { min: 1, step: 1 } }}
            fullWidth
          />
        </Stack>
      </Stack>
    </SectionCard>
  );
}
