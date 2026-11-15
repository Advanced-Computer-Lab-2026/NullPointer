import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import { Button, MenuItem, Stack, TextField } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { createTerm, getTerms, updateTerm } from '../../api/terms';
import { getErrorMessage } from '../../api/http';
import { TERM_SEASONS } from '../../utils/constants';
import { getFieldErrors } from '../../utils/formErrors';
import {
  emptyTermTimes,
  emptyTermValues,
  TERM_DATE_FIELDS,
  toIsoTermDate,
  toTermDate,
  toTermTime,
  validateTermPayload,
} from '../../utils/terms';
import {
  DataTable,
  FormActions,
  InlineAlert,
  PageContainer,
  PageHeader,
  SectionCard,
  useNotify,
} from '../../ui';

const labelTerm = (term) => `${term.academicYear} — ${term.season}`;
const formatDateTime = (value) => (value ? `${toTermDate(value)} · ${toTermTime(value)}` : '-');

export default function TermsPage() {
  const notify = useNotify();
  const [terms, setTerms] = useState([]);
  const [listState, setListState] = useState({ loading: true, error: '' });
  const [editing, setEditing] = useState(null);
  const [values, setValues] = useState(emptyTermValues);
  const [times, setTimes] = useState(emptyTermTimes);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setListState({ loading: true, error: '' });
    getTerms()
      .then((records) => {
        setTerms(records);
        setListState({ loading: false, error: '' });
      })
      .catch((error) => setListState({ loading: false, error: getErrorMessage(error) }));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function beginCreate() {
    setEditing(null);
    setValues(emptyTermValues());
    setTimes(emptyTermTimes());
    setErrors({});
    setFormError('');
  }

  function beginEdit(term) {
    setEditing(term);
    setValues({
      academicYear: term.academicYear ?? '',
      season: term.season ?? '',
    });
    setTimes(
      Object.fromEntries(TERM_DATE_FIELDS.map(({ name }) => [name, toTermTime(term[name])])),
    );
    setValues((current) => ({
      ...current,
      ...Object.fromEntries(TERM_DATE_FIELDS.map(({ name }) => [name, toTermDate(term[name])])),
    }));
    setErrors({});
    setFormError('');
  }

  function changeValue(name, value) {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  function changeTime(name, value) {
    setTimes((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function submit(event) {
    event.preventDefault();
    const payload = {
      academicYear: values.academicYear.trim(),
      season: values.season,
      ...Object.fromEntries(
        TERM_DATE_FIELDS.map(({ name }) => [name, toIsoTermDate(values[name], times[name])]),
      ),
    };
    const nextErrors = validateTermPayload(payload);
    for (const { name } of TERM_DATE_FIELDS) {
      if (!payload[name]) nextErrors[name] = 'Enter a valid date and time.';
    }
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      setFormError('Could not save. Check the highlighted fields.');
      return;
    }
    setSaving(true);
    setErrors({});
    setFormError('');
    try {
      const saved = editing ? await updateTerm(editing._id, payload) : await createTerm(payload);
      setTerms((current) => [saved, ...current.filter((term) => term._id !== saved._id)]);
      notify.success(editing ? 'Academic term updated' : 'Academic term created');
      beginEdit(saved);
    } catch (error) {
      const fieldErrors = getFieldErrors(error);
      setErrors(fieldErrors);
      setFormError(
        fieldErrors._general ?? (Object.keys(fieldErrors).length ? '' : getErrorMessage(error)),
      );
    } finally {
      setSaving(false);
    }
  }

  const columns = [
    { key: 'term', header: 'Academic term', render: labelTerm },
    {
      key: 'termStart',
      header: 'Term dates',
      render: (term) => `${formatDateTime(term.termStart)} — ${formatDateTime(term.termEnd)}`,
    },
    {
      key: 'teachingStart',
      header: 'Teaching dates',
      render: (term) =>
        `${formatDateTime(term.teachingStart)} — ${formatDateTime(term.teachingEnd)}`,
    },
    {
      key: 'advisingDeadline',
      header: 'Advising deadline',
      render: (term) => formatDateTime(term.advisingDeadline),
    },
    {
      key: 'swapDeadline',
      header: 'Swap deadline',
      render: (term) => formatDateTime(term.swapDeadline),
    },
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Academic terms"
        description="Set the term calendar and the deadlines that control advising and whole-schedule swaps."
        actions={
          <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={beginCreate}>
            New term
          </Button>
        }
      />
      <SectionCard
        title={editing ? `Edit ${labelTerm(editing)}` : 'Create an academic term'}
        description="Use dates as DD/MM/YYYY and times as HH:mm. No seconds or timezone selection is needed."
      >
        <form onSubmit={submit} noValidate>
          <Stack spacing={3}>
            {formError && (
              <InlineAlert severity="error" title="Could not save">
                {formError}
              </InlineAlert>
            )}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Academic year"
                required
                value={values.academicYear}
                onChange={(event) => changeValue('academicYear', event.target.value)}
                error={!!errors.academicYear}
                helperText={errors.academicYear ?? 'For example, 2026/2027.'}
                fullWidth
              />
              <TextField
                select
                label="Season"
                required
                value={values.season}
                onChange={(event) => changeValue('season', event.target.value)}
                error={!!errors.season}
                helperText={errors.season ?? 'Choose the term season.'}
                fullWidth
              >
                {TERM_SEASONS.map((season) => (
                  <MenuItem key={season} value={season}>
                    {season}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
            <SectionCard
              title="Term and teaching dates"
              description="These dates describe when the term and its teaching period run."
            >
              <Stack spacing={2}>
                {TERM_DATE_FIELDS.slice(0, 4).map(({ name, label }) => (
                  <DateTimeField
                    key={name}
                    label={label}
                    value={values[name]}
                    time={times[name]}
                    error={errors[name]}
                    onDateChange={(value) => changeValue(name, value)}
                    onTimeChange={(value) => changeTime(name, value)}
                  />
                ))}
              </Stack>
            </SectionCard>
            <SectionCard
              title="Action deadlines"
              description="Affected actions are blocked after their applicable deadline."
            >
              <Stack spacing={2}>
                {TERM_DATE_FIELDS.slice(4).map(({ name, label }) => (
                  <DateTimeField
                    key={name}
                    label={label}
                    value={values[name]}
                    time={times[name]}
                    error={errors[name]}
                    onDateChange={(value) => changeValue(name, value)}
                    onTimeChange={(value) => changeTime(name, value)}
                  />
                ))}
              </Stack>
            </SectionCard>
            <FormActions
              onCancel={beginCreate}
              submitLabel={editing ? 'Save changes' : 'Create term'}
              loading={saving}
            />
          </Stack>
        </form>
      </SectionCard>
      <SectionCard
        title="Existing terms"
        description="Select a term to update its dates and deadlines."
        flush
      >
        <DataTable
          columns={columns}
          rows={terms}
          loading={listState.loading}
          error={listState.error}
          onRetry={load}
          onRowClick={beginEdit}
          emptyTitle="No academic terms yet"
          emptyDescription="Create the first term to begin scheduling."
        />
      </SectionCard>
    </PageContainer>
  );
}

function DateTimeField({ label, value, time, error, onDateChange, onTimeChange }) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
      <TextField
        label={label}
        required
        value={value}
        placeholder="DD/MM/YYYY"
        onChange={(event) => onDateChange(event.target.value)}
        error={!!error}
        helperText={error}
        inputProps={{ inputMode: 'numeric', maxLength: 10 }}
        fullWidth
      />
      <TextField
        label={`${label} time`}
        required
        value={time}
        placeholder="HH:mm"
        onChange={(event) => onTimeChange(event.target.value)}
        error={!!error}
        helperText={error ? 'Correct the date or time.' : '24-hour time.'}
        inputProps={{ inputMode: 'numeric', maxLength: 5 }}
        fullWidth
      />
    </Stack>
  );
}
