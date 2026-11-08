import { useEffect, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormHelperText,
  FormLabel,
  MenuItem,
  Stack,
  TextField,
} from '@mui/material';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { getFieldErrors } from '../../utils/formErrors';
import { getSwapDestinations, getSwapTerms } from '../../api/swapDestinations';
import {
  createSwapRequest,
  getCurrentSwapRequest,
  withdrawSwapRequest,
} from '../../api/swapRequests';
import WeeklySchedule from '../../components/WeeklySchedule';
import { SLOT_TYPE_LABELS } from '../../utils/constants';
import {
  ConfirmDialog,
  DetailsList,
  EmptyState,
  ErrorState,
  FormActions,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';

// Formats a term as "YYYY/YYYY Season".
const termLabel = (term) => `${term.academicYear} ${term.season}`;

// Formats a deadline as "6 Nov 2026, 14:00" (UI_GUIDE copy rules).
const formatDeadline = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

// Lists group numbers as "2, 3".
const groupList = (groups) => (groups ?? []).join(', ');

// Maps API sessions to the shape WeeklySchedule expects (the same mapping as the swap destinations page).
function toScheduleSessions(sessions) {
  return (sessions ?? []).map((s) => ({
    key: `${s.slotId}${s.week ?? ''}`,
    day: s.day,
    startTime: s.startTime,
    endTime: s.endTime,
    title: s.courseCode,
    subtitle: `${SLOT_TYPE_LABELS[s.slotType] ?? s.slotType} - ${s.room}`,
    week: s.week ?? undefined,
  }));
}

// Loads the destinations and the open request of a term together; one result for the page.
async function loadTermDetails(term) {
  const [destinations, current] = await Promise.all([
    getSwapDestinations(term),
    getCurrentSwapRequest(term),
  ]);
  return { destinations, current };
}

// REQ-035: a normal student submits a whole-schedule swap request. The current group and complete schedule come from
// the processed record and are read-only; the student only chooses one or more eligible desired groups.
export default function NewSwapRequestPage() {
  const navigate = useNavigate();
  const notify = useNotify();

  const [termsVersion, setTermsVersion] = useState(0);
  const [termsResult, setTermsResult] = useState({ version: -1, terms: [], error: '' });
  const [termChoice, setTermChoice] = useState('');
  const [detailsVersion, setDetailsVersion] = useState(0);
  const [detailsResult, setDetailsResult] = useState({ key: '', data: null, error: '' });

  const [selection, setSelection] = useState({ key: '', groups: [] });
  const [fieldError, setFieldError] = useState('');
  const [formError, setFormError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  // Loads the terms in which the student has a schedule; a stale response is ignored after cleanup.
  useEffect(() => {
    let active = true;
    getSwapTerms()
      .then((terms) => {
        if (active) setTermsResult({ version: termsVersion, terms: terms ?? [], error: '' });
      })
      .catch((error) => {
        if (active)
          setTermsResult({ version: termsVersion, terms: [], error: getErrorMessage(error) });
      });
    return () => {
      active = false;
    };
  }, [termsVersion]);

  // Loading and the selected term are derived during render (no setState inside effects).
  const termsLoading = termsResult.version !== termsVersion;
  const terms = termsLoading ? [] : termsResult.terms;
  const selectedTerm = terms.find((t) => t._id === termChoice)?._id ?? terms[0]?._id ?? '';
  const detailsKey = selectedTerm ? `${selectedTerm}|${detailsVersion}` : '';

  // Loads the current group, the eligible groups and any open request for the selected term.
  useEffect(() => {
    if (!selectedTerm) return undefined;
    let active = true;
    const key = `${selectedTerm}|${detailsVersion}`;
    loadTermDetails(selectedTerm)
      .then((data) => {
        if (active) setDetailsResult({ key, data, error: '' });
      })
      .catch((error) => {
        if (active) setDetailsResult({ key, data: null, error: getErrorMessage(error) });
      });
    return () => {
      active = false;
    };
  }, [selectedTerm, detailsVersion]);

  const detailsLoading = Boolean(detailsKey) && detailsResult.key !== detailsKey;
  const data = detailsLoading ? null : detailsResult.data;
  const detailsError = detailsLoading ? '' : detailsResult.error;
  const currentGroup = data?.destinations.currentGroup ?? null;
  const destinations = data?.destinations.destinations ?? [];
  const current = data?.current ?? null;
  const openRequest = current?.request ?? null;
  // The choice belongs to one term; switching term starts with nothing chosen.
  const chosen = selection.key === selectedTerm ? selection.groups : [];
  const canSubmit =
    Boolean(data) && !openRequest && !current?.deadlinePassed && destinations.length > 0;

  // Switches the term and clears the messages of the previous one.
  const changeTerm = (value) => {
    setTermChoice(value);
    setFieldError('');
    setFormError('');
  };

  // Adds or removes one desired group.
  const toggleGroup = (groupNumber) => {
    const next = chosen.includes(groupNumber)
      ? chosen.filter((g) => g !== groupNumber)
      : [...chosen, groupNumber];
    setSelection({ key: selectedTerm, groups: next });
    setFieldError('');
  };

  // Checks the form, then asks for confirmation before sending.
  const review = (event) => {
    event.preventDefault();
    setFormError('');
    if (chosen.length === 0) {
      setFieldError('Choose at least one desired group');
      return;
    }
    setConfirmOpen(true);
  };

  // Sends the request; on success shows the open request, on failure keeps the form with the server's reason.
  const submit = async () => {
    setSaving(true);
    try {
      await createSwapRequest({ term: selectedTerm, desiredGroups: chosen });
      notify.success('Swap request submitted');
      setConfirmOpen(false);
      setSelection({ key: '', groups: [] });
      setDetailsVersion((v) => v + 1);
    } catch (error) {
      const errors = getFieldErrors(error);
      const message = getErrorMessage(error);
      setConfirmOpen(false);
      setFieldError(errors.desiredGroups ?? '');
      setFormError(errors.desiredGroups ? '' : message);
      notify.error(errors.desiredGroups ? 'Could not submit. Check the desired groups.' : message);
    } finally {
      setSaving(false);
    }
  };

  // REQ-039: withdraws the open request after a confirmation, then reloads the term so the form shows again (or the
  // server's reason, for example when the request was completed meanwhile).
  const withdraw = async () => {
    setWithdrawing(true);
    try {
      await withdrawSwapRequest(openRequest._id);
      notify.success('Swap request withdrawn');
    } catch (error) {
      notify.error(getErrorMessage(error));
    } finally {
      setWithdrawing(false);
      setWithdrawOpen(false);
      setDetailsVersion((v) => v + 1);
    }
  };

  // Destination labels include major and semester, because a group of another major can have the same courses.
  const destinationLabel = (group) =>
    `Group ${group.groupNumber} (${group.major}, semester ${group.semester})`;

  return (
    <PageContainer>
      <PageHeader
        title="New swap request"
        description="Ask to swap your whole schedule into another group. Your current group and schedule come from your processed record."
        actions={
          <Button component={RouterLink} to="/swap-destinations" variant="outlined">
            Compare group schedules
          </Button>
        }
      />

      {termsLoading && <LoadingState variant="page" />}

      {!termsLoading && termsResult.error && (
        <ErrorState
          title="Could not load your terms"
          message={termsResult.error}
          onRetry={() => setTermsVersion((v) => v + 1)}
        />
      )}

      {!termsLoading && !termsResult.error && terms.length === 0 && (
        <EmptyState
          title="No schedule to swap yet"
          description="A swap request needs a processed standard schedule. You can submit one once your Coordinator assigns you to a group."
        />
      )}

      {terms.length > 0 && (
        <>
          {/* A picker is only useful when the student has schedules in several terms (older ones). */}
          {terms.length > 1 && (
            <SectionCard title="Term" description="The term whose schedule you want to swap.">
              <TextField
                select
                label="Term"
                value={selectedTerm}
                onChange={(e) => changeTerm(e.target.value)}
                sx={{ minWidth: 240, maxWidth: '100%' }}
              >
                {terms.map((t) => (
                  <MenuItem key={t._id} value={t._id}>
                    {termLabel(t)} (Group {t.groupNumber})
                  </MenuItem>
                ))}
              </TextField>
            </SectionCard>
          )}

          {detailsLoading && <LoadingState variant="cards" rows={2} />}

          {detailsError && (
            <ErrorState
              title="Could not load this term"
              message={detailsError}
              onRetry={() => setDetailsVersion((v) => v + 1)}
            />
          )}

          {data && currentGroup && (
            <SectionCard
              title="Your current group"
              description="Read from your processed schedule. You cannot change it here."
            >
              <Stack spacing={2}>
                <DetailsList
                  columns={3}
                  items={[
                    { label: 'Term', value: current?.term ? termLabel(current.term) : '' },
                    { label: 'Group', value: currentGroup.groupNumber },
                    { label: 'Major', value: currentGroup.major },
                    { label: 'Semester', value: currentGroup.semester },
                    { label: 'Courses', value: (currentGroup.courseCodes ?? []).join(', ') },
                    { label: 'Swap deadline', value: formatDeadline(current?.term?.swapDeadline) },
                  ]}
                />
                <WeeklySchedule sessions={toScheduleSessions(currentGroup.sessions)} />
              </Stack>
            </SectionCard>
          )}

          {data && openRequest && (
            <SectionCard
              title="Your open swap request"
              actions={
                <Button color="error" variant="outlined" onClick={() => setWithdrawOpen(true)}>
                  Withdraw request
                </Button>
              }
            >
              <Stack spacing={2}>
                <InlineAlert severity="info" title="You already have an open swap request">
                  {openRequest.term?._id && openRequest.term._id !== selectedTerm
                    ? `Your open request is for ${termLabel(openRequest.term)}. `
                    : ''}
                  You can have only one active swap request. It stays open until the swap deadline,
                  until a student in one of your desired groups completes it, or until you withdraw
                  it.
                </InlineAlert>
                <DetailsList
                  columns={3}
                  items={[
                    { label: 'Status', value: <StatusChip status={openRequest.status} /> },
                    {
                      label: 'Term',
                      value: openRequest.term?.academicYear ? termLabel(openRequest.term) : '',
                    },
                    { label: 'From group', value: openRequest.fromGroup },
                    { label: 'Desired groups', value: groupList(openRequest.desiredGroups) },
                    { label: 'Submitted', value: formatDeadline(openRequest.createdAt) },
                    { label: 'Open until', value: formatDeadline(openRequest.swapDeadline) },
                  ]}
                />
              </Stack>
            </SectionCard>
          )}

          {data && !openRequest && current?.deadlinePassed && (
            <InlineAlert severity="warning" title="The swap deadline has passed">
              The swap deadline for {termLabel(current.term)} was{' '}
              {formatDeadline(current.term.swapDeadline)}. You can no longer submit a swap request
              for this term.
            </InlineAlert>
          )}

          {data && !openRequest && !current?.deadlinePassed && destinations.length === 0 && (
            <EmptyState
              title="No group to swap with"
              description="No other group in this term has exactly your courses, so a swap request is not possible."
            />
          )}

          {canSubmit && (
            <SectionCard
              title="Desired groups"
              description="Choose every group you would accept to move into. Each one has exactly your courses."
            >
              <form onSubmit={review} noValidate>
                <Stack spacing={2}>
                  {formError && <InlineAlert severity="error">{formError}</InlineAlert>}
                  <FormControl error={Boolean(fieldError)} component="fieldset" variant="standard">
                    <FormLabel component="legend">Groups you can swap into</FormLabel>
                    <FormGroup>
                      {destinations.map((group) => (
                        <FormControlLabel
                          key={group.templateId}
                          control={
                            <Checkbox
                              checked={chosen.includes(group.groupNumber)}
                              onChange={() => toggleGroup(group.groupNumber)}
                            />
                          }
                          label={destinationLabel(group)}
                        />
                      ))}
                    </FormGroup>
                    <FormHelperText>
                      {fieldError ||
                        'A student in one of these groups can complete your request until the swap deadline.'}
                    </FormHelperText>
                  </FormControl>
                  <FormActions
                    onCancel={() => navigate('/swap-destinations')}
                    submitLabel="Submit request"
                    loading={saving}
                  />
                </Stack>
              </form>
            </SectionCard>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Submit this swap request?"
        description={`You ask to move from group ${currentGroup?.groupNumber ?? '-'} into group ${groupList(
          [...chosen].sort((a, b) => a - b),
        )}. If a student from one of these groups completes it, your whole schedule is swapped with theirs. You can have only one open request.`}
        confirmLabel="Submit request"
        loading={saving}
        onClose={() => setConfirmOpen(false)}
        onConfirm={submit}
      />

      <ConfirmDialog
        open={withdrawOpen && Boolean(openRequest)}
        title="Withdraw this swap request?"
        description={
          openRequest
            ? `Your request to move from group ${openRequest.fromGroup} into group ${groupList(
                openRequest.desiredGroups,
              )} is closed, and no other student can take it. You can submit a new request before the swap deadline.`
            : ''
        }
        confirmLabel="Withdraw request"
        tone="error"
        loading={withdrawing}
        onClose={() => setWithdrawOpen(false)}
        onConfirm={withdraw}
      />
    </PageContainer>
  );
}
