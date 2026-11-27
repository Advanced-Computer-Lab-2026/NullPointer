import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { createTerm, getTerms, updateTerm } from '../../api/terms';
import TermStandingsSection from './TermStandingsSection';
import { getErrorMessage } from '../../api/http';
import { TERM_SEASONS } from '../../utils/constants';
import { getFieldErrors } from '../../utils/formErrors';
import {
  emptyTermTimes,
  emptyTermValues,
  TERM_DATE_FIELDS,
  toIsoTermDate,
  toTermDate,
  toTermPickerDate,
  toTermTime,
  validateTermPayload,
} from '../../utils/terms';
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
  useNotify,
} from '../../ui';
import AlarmOutlinedIcon from '@mui/icons-material/AlarmOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';

const labelTerm = (term) => `${term.academicYear} — ${term.season}`;
const formatDateTime = (value) => (value ? `${toTermDate(value)} · ${toTermTime(value)}` : '-');

// UI revamp: each view has its own address, so the layout's breadcrumb is the way back (no own Back buttons):
//   /terms              the list
//   /terms/new          create a term                 (breadcrumb: Academic terms › New)
//   /terms/:id          one term's details            (breadcrumb: Academic terms › Details)
//   /terms/:id/edit     edit that term                (breadcrumb: Academic terms › Edit)
function useTermsRoute() {
  const { pathname } = useLocation();
  const path = pathname.replace(/\/+$/, '');
  if (path === '/terms/new') return { view: 'form', id: null };
  const match = /^\/terms\/([^/]+)(\/edit)?$/.exec(path);
  if (!match) return { view: 'list', id: null };
  return { view: match[2] ? 'form' : 'details', id: match[1] };
}

export default function TermsPage() {
  const notify = useNotify();
  const navigate = useNavigate();
  const { view, id: routeId } = useTermsRoute();
  const [terms, setTerms] = useState([]);
  const [listState, setListState] = useState({ loading: true, error: '' });
  const selected = routeId ? (terms.find((term) => term._id === routeId) ?? null) : null;
  // Which term the form was last filled for ('new' or an id); the form is filled again when that changes.
  const [formFor, setFormFor] = useState(null);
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

  // Fills the form for a term (or empty for a new one). Called while rendering when the address changes to a form.
  function fillForm(term = null) {
    setValues(
      term
        ? {
            academicYear: term.academicYear ?? '',
            season: term.season ?? '',
            ...Object.fromEntries(
              TERM_DATE_FIELDS.map(({ name }) => [name, toTermPickerDate(term[name])]),
            ),
          }
        : emptyTermValues(),
    );
    setTimes(
      term
        ? Object.fromEntries(TERM_DATE_FIELDS.map(({ name }) => [name, toTermTime(term[name])]))
        : emptyTermTimes(),
    );
    setErrors({});
    setFormError('');
  }

  const formKey = view === 'form' ? (routeId ?? 'new') : null;
  if (formKey && formKey !== formFor && (formKey === 'new' || selected)) {
    setFormFor(formKey);
    fillForm(selected);
  }

  const openForm = (term = null) => navigate(term ? `/terms/${term._id}/edit` : '/terms/new');
  const openDetails = (term) => navigate(`/terms/${term._id}`);
  const leaveForm = () => navigate(routeId ? `/terms/${routeId}` : '/terms');

  function changeValue(name, value) {
    setValues((current) => ({ ...current, [name]: value }));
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
    for (const { name } of TERM_DATE_FIELDS)
      if (!payload[name]) nextErrors[name] = 'Choose a valid date and time.';
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      setFormError('Could not save. Check the highlighted fields.');
      return;
    }
    setSaving(true);
    setErrors({});
    setFormError('');
    try {
      const saved = selected ? await updateTerm(selected._id, payload) : await createTerm(payload);
      setTerms((current) => [saved, ...current.filter((term) => term._id !== saved._id)]);
      setFormFor(null);
      navigate(`/terms/${saved._id}`);
      notify.success(selected ? 'Academic term updated' : 'Academic term created');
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
      header: 'Term period',
      render: (term) => `${formatDateTime(term.termStart)} — ${formatDateTime(term.termEnd)}`,
    },
    {
      key: 'teachingStart',
      header: 'Teaching period',
      render: (term) =>
        `${formatDateTime(term.teachingStart)} — ${formatDateTime(term.teachingEnd)}`,
    },
    {
      key: 'advisingDeadline',
      header: 'Advising deadline',
      render: (term) => formatDateTime(term.advisingDeadline),
    },
    {
      key: 'open',
      header: 'Details',
      align: 'right',
      // A real button, so keyboard and screen-reader users can open a row too.
      render: (term) => (
        <Button
          size="small"
          aria-label={`View ${labelTerm(term)}`}
          onClick={(event) => {
            event.stopPropagation();
            openDetails(term);
          }}
        >
          View
        </Button>
      ),
    },
  ];

  // A details or edit address opened directly waits for the list, then says so when the term does not exist.
  if (view !== 'list' && routeId && !selected) {
    return (
      <PageContainer>
        {listState.loading ? (
          <LoadingState
            header={{ actions: 1 }}
            sections={
              view === 'details'
                ? [
                    { kind: 'details', rows: 2 },
                    { kind: 'details', rows: 1 },
                    { kind: 'text', rows: 2 },
                  ]
                : [
                    { kind: 'form', fields: 2 },
                    { kind: 'form', fields: 8 },
                  ]
            }
          />
        ) : (
          <ErrorState
            title="Term not found"
            message={
              listState.error ||
              'This academic term does not exist. Open Academic terms to pick another one.'
            }
            onRetry={listState.error ? load : undefined}
          />
        )}
      </PageContainer>
    );
  }

  if (view === 'details' && selected) {
    return (
      <PageContainer maxWidth="lg">
        <PageHeader
          title={labelTerm(selected)}
          description="Review this term's calendar and deadline settings."
          actions={
            <Button
              variant="contained"
              startIcon={<EditOutlinedIcon />}
              onClick={() => openForm(selected)}
            >
              Edit term
            </Button>
          }
        />
        <SectionCard icon={CalendarMonthOutlinedIcon} title="Term calendar">
          <DetailsList
            items={[
              { label: 'Term start', value: formatDateTime(selected.termStart) },
              { label: 'Term end', value: formatDateTime(selected.termEnd) },
              { label: 'Teaching start', value: formatDateTime(selected.teachingStart) },
              { label: 'Teaching end', value: formatDateTime(selected.teachingEnd) },
            ]}
          />
        </SectionCard>
        <SectionCard icon={AlarmOutlinedIcon}
          title="Action deadlines"
          description="Affected actions are blocked after their applicable deadline."
        >
          <DetailsList
            items={[
              { label: 'Advising deadline', value: formatDateTime(selected.advisingDeadline) },
              {
                label: 'Whole-schedule swap deadline',
                value: formatDateTime(selected.swapDeadline),
              },
            ]}
          />
        </SectionCard>
        <TermStandingsSection key={selected._id} term={selected} />
      </PageContainer>
    );
  }

  if (view === 'form') {
    return (
      <PageContainer maxWidth="lg">
        <PageHeader
          title={selected ? `Edit ${labelTerm(selected)}` : 'Create academic term'}
          description="Choose each date and time from the picker. Times are saved to the minute, without seconds or timezone controls."
        />
        <form onSubmit={submit} noValidate>
          <Stack spacing={4}>
            {formError && (
              <InlineAlert severity="error" title="Could not save">
                {formError}
              </InlineAlert>
            )}
            <SectionCard step title="Term identity">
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
            </SectionCard>
            <SectionCard step title="Term and teaching dates">
              <Stack spacing={2}>
                {TERM_DATE_FIELDS.slice(0, 4).map(({ name, label }) => (
                  <DateTimeField
                    key={name}
                    label={label}
                    date={values[name]}
                    time={times[name]}
                    error={errors[name]}
                    onDate={(value) => changeValue(name, value)}
                    onTime={(value) => {
                      setTimes((current) => ({ ...current, [name]: value }));
                      setErrors((current) => ({ ...current, [name]: undefined }));
                    }}
                  />
                ))}
              </Stack>
            </SectionCard>
            <SectionCard step
              title="Action deadlines"
              description="Affected actions are blocked after their applicable deadline."
            >
              <Stack spacing={2}>
                {TERM_DATE_FIELDS.slice(4).map(({ name, label }) => (
                  <DateTimeField
                    key={name}
                    label={label}
                    date={values[name]}
                    time={times[name]}
                    error={errors[name]}
                    onDate={(value) => changeValue(name, value)}
                    onTime={(value) => {
                      setTimes((current) => ({ ...current, [name]: value }));
                      setErrors((current) => ({ ...current, [name]: undefined }));
                    }}
                  />
                ))}
              </Stack>
            </SectionCard>
            <FormActions
              onCancel={leaveForm}
              submitLabel={selected ? 'Save changes' : 'Create term'}
              loading={saving}
            />
          </Stack>
        </form>
      </PageContainer>
    );
  }

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Academic terms"
        description="Review terms, then open one to edit its calendar and action deadlines."
        actions={
          <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => openForm()}>
            New term
          </Button>
        }
      />
      <SectionCard icon={ListAltOutlinedIcon}
        title="Existing terms"
        description="Select a term to review it, then choose Edit term to change its dates."
        flush
      >
        <DataTable
          columns={columns}
          rows={terms}
          loading={listState.loading}
          error={listState.error}
          onRetry={load}
          onRowClick={openDetails}
          emptyTitle="No academic terms yet"
          emptyDescription="Create the first term to begin scheduling."
        />
      </SectionCard>
    </PageContainer>
  );
}

function DateTimeField({ label, date, time, error, onDate, onTime }) {
  return (
    <Box sx={{ borderLeft: 2, borderColor: 'divider', pl: 2 }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1.25 }}>
        {label}
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField
          type="date"
          required
          value={date}
          onChange={(event) => onDate(event.target.value)}
          error={!!error}
          helperText={error ?? 'Choose a date.'}
          slotProps={{ htmlInput: { 'aria-label': `${label} date` } }}
          fullWidth
        />
        <TextField
          type="time"
          required
          value={time}
          onChange={(event) => onTime(event.target.value)}
          error={!!error}
          helperText={error ? 'Correct the date or time.' : '24-hour time.'}
          slotProps={{ htmlInput: { step: 60, 'aria-label': `${label} time` } }}
          fullWidth
        />
      </Stack>
    </Box>
  );
}
