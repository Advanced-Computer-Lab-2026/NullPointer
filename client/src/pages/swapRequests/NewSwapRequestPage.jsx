import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  ButtonBase,
  Checkbox,
  Chip,
  FormHelperText,
  MenuItem,
  Stack,
  TextField,
  Typography,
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
import { toScheduleSessions } from '../../utils/swapSessions';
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
  useUrlListState,
} from '../../ui';
import { palette } from '../../ui/themeVars';
import { WEEK_DAYS } from '../../utils/scheduleConstants';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';

// Formats a term as "YYYY/YYYY Season".
const termLabel = (term) => `${term.academicYear} ${term.season}`;

// Formats a deadline as "6 Nov 2026, 14:00" (UI_GUIDE copy rules).
const formatDeadline = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

// Lists group numbers as "2, 3".
const groupList = (groups) => (groups ?? []).join(', ');

// Loads the destinations and the open request of a term together; one result for the page.
async function loadTermDetails(term) {
  const [destinations, current] = await Promise.all([
    getSwapDestinations(term),
    getCurrentSwapRequest(term),
  ]);
  return { destinations, current };
}

// "2 days off · starts 08:30": a one-line hint about a group's week, so groups can be compared before opening them.
function weekHint(sessions = []) {
  const days = new Set(sessions.map((s) => s.day));
  const off = WEEK_DAYS.filter((d) => !days.has(d)).length;
  const starts = sessions.map((s) => s.startTime).sort();
  return `${off} day${off === 1 ? '' : 's'} off${starts.length ? ` · starts ${starts[0]}` : ''}`;
}

// "Closes in 3 days" / "Closes in 5 h" / "Closed": the swap deadline as a chip.
function deadlineChip(value) {
  if (!value) return null;
  const hours = dayjs(value).diff(dayjs(), 'hour');
  if (hours < 0) return <Chip size="small" variant="outlined" label="Swaps closed" />;
  const label = hours < 24 ? `Closes in ${hours} h` : `Closes in ${Math.ceil(hours / 24)} days`;
  return <Chip size="small" color={hours < 48 ? 'error' : 'secondary'} label={label} />;
}

// One row of the group list: a checkbox to choose it (when a request can be made) and the row itself to view its week.
function GroupRow({ title, hint, selected, onView, checkbox, tag }) {
  return (
    <Box
      sx={(t) => ({
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        pl: checkbox ? 0.5 : 1.5,
        pr: 1,
        borderRadius: 1,
        border: '1px solid',
        borderColor: selected ? palette(t).primary.main : 'divider',
        bgcolor: selected ? palette(t).action?.selected : 'background.paper',
      })}
    >
      {checkbox}
      <ButtonBase
        onClick={onView}
        aria-pressed={selected}
        aria-label={`View the week of ${title}`}
        sx={{
          flex: 1,
          justifyContent: 'flex-start',
          textAlign: 'left',
          py: 1.1,
          borderRadius: 1,
          minWidth: 0,
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600, fontSize: 14 }} noWrap>
            {title}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
            {hint}
          </Typography>
        </Box>
      </ButtonBase>
      {tag}
    </Box>
  );
}

// REQ-034 + REQ-035 on one page (UI revamp, PM feedback week: "Swap groups"). The student looks through the groups
// with exactly their courses (REQ-034: each group number and its complete lecture, tutorial and lab week), ticks the
// ones they would accept and submits the request right here (REQ-035). The current group and schedule come from the
// processed record and are read-only. REQ-039: an open request can be withdrawn here. The term is kept in the URL
// (?term=), so the old /swap-destinations?term=... links open the same view.
export default function NewSwapRequestPage() {
  const notify = useNotify();
  const { values: urlValues, setValue: setUrlValue } = useUrlListState({ term: '' });
  const termChoice = urlValues.term;
  const [viewed, setViewed] = useState({ key: '', group: 'current' });

  const [termsVersion, setTermsVersion] = useState(0);
  const [termsResult, setTermsResult] = useState({ version: -1, terms: [], error: '' });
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
    setUrlValue('term', value);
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

  // The group whose week is shown on the right: the student's own group until they pick another one.
  const viewedKey = viewed.key === selectedTerm ? viewed.group : 'current';
  const viewedGroup =
    viewedKey === 'current'
      ? currentGroup
      : (destinations.find((g) => g.templateId === viewedKey) ?? currentGroup);
  const view = (key) => setViewed({ key: selectedTerm, group: key });
  const deadline = current?.term?.swapDeadline;

  // Destination labels include major and semester, because a group of another major can have the same courses.
  const destinationLabel = (group) =>
    `Group ${group.groupNumber} (${group.major}, semester ${group.semester})`;

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Swap groups"
        description="Look through every group with exactly your courses, tick the ones you would move into and send one swap request."
        meta={
          data && currentGroup ? (
            <>
              {current?.term && (
                <Chip size="small" variant="outlined" label={termLabel(current.term)} />
              )}
              <Chip
                size="small"
                variant="outlined"
                label={`Your group: ${currentGroup.groupNumber}`}
              />
              {deadlineChip(deadline)}
            </>
          ) : null
        }
        actions={
          terms.length > 1 ? (
            /* A picker is only useful when the student has schedules in several terms (older ones). */
            <TextField
              select
              size="small"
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
          ) : null
        }
      />

      {termsLoading && (
        <LoadingState
          variant="sections"
          sections={[{ kind: 'form', fields: 1, columns: 1 }, 'details']}
        />
      )}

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
          {detailsLoading && <LoadingState variant="cards" rows={2} />}

          {detailsError && (
            <ErrorState
              title="Could not load this term"
              message={detailsError}
              onRetry={() => setDetailsVersion((v) => v + 1)}
            />
          )}

          {data && openRequest && (
            <SectionCard icon={SwapHorizOutlinedIcon}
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

          {data && currentGroup && (
            <SectionCard icon={GroupOutlinedIcon}
              title="Your current group"
              description="Read from your processed schedule. You cannot change it here."
            >
              <DetailsList
                columns={4}
                items={[
                  { label: 'Group', value: currentGroup.groupNumber },
                  { label: 'Major', value: currentGroup.major },
                  { label: 'Semester', value: currentGroup.semester },
                  { label: 'Courses', value: (currentGroup.courseCodes ?? []).join(', ') },
                ]}
              />
            </SectionCard>
          )}

          {data && !openRequest && !current?.deadlinePassed && destinations.length === 0 && (
            <EmptyState
              title="No group to swap with"
              description="No other group in this term has exactly your courses, so a swap request is not possible."
            />
          )}

          {data && currentGroup && (
            <SectionCard icon={GroupsOutlinedIcon}
              title="Groups you can swap into"
              description={
                canSubmit
                  ? 'Select a group to see its week. Tick every group you would accept, then submit one request.'
                  : 'Select a group to see its week. Each one has exactly your courses.'
              }
            >
              <Box
                component="form"
                onSubmit={review}
                noValidate
                sx={{
                  display: 'grid',
                  gap: 3,
                  gridTemplateColumns: { xs: '1fr', lg: '300px minmax(0, 1fr)' },
                  alignItems: 'start',
                }}
              >
                <Stack spacing={1} role="group" aria-label="Groups you can swap into">
                  {formError && <InlineAlert severity="error">{formError}</InlineAlert>}
                  <GroupRow
                    title={`Your group (current): ${currentGroup.groupNumber}`}
                    hint={weekHint(currentGroup.sessions)}
                    selected={viewedKey === 'current'}
                    onView={() => view('current')}
                  />
                  {destinations.map((group) => {
                    const requested = openRequest?.desiredGroups?.includes(group.groupNumber);
                    return (
                      <GroupRow
                        key={group.templateId}
                        title={destinationLabel(group)}
                        hint={weekHint(group.sessions)}
                        selected={viewedKey === group.templateId}
                        onView={() => view(group.templateId)}
                        tag={
                          requested ? (
                            <Chip size="small" color="secondary" label="Requested" />
                          ) : null
                        }
                        checkbox={
                          canSubmit ? (
                            <Checkbox
                              checked={chosen.includes(group.groupNumber)}
                              onChange={() => toggleGroup(group.groupNumber)}
                              slotProps={{ input: { 'aria-label': destinationLabel(group) } }}
                            />
                          ) : null
                        }
                      />
                    );
                  })}
                  {canSubmit && (
                    <FormHelperText error={Boolean(fieldError)} sx={{ mx: 0.5 }}>
                      {fieldError ||
                        'A student in one of these groups can complete your request until the swap deadline.'}
                    </FormHelperText>
                  )}
                </Stack>

                <Box sx={{ minWidth: 0 }}>
                  {viewedGroup && (
                    <>
                      <Typography variant="h6" component="h3" sx={{ mb: 1.5 }}>
                        {viewedGroup === currentGroup
                          ? `Your group ${currentGroup.groupNumber} (current)`
                          : destinationLabel(viewedGroup)}
                      </Typography>
                      <WeeklySchedule sessions={toScheduleSessions(viewedGroup.sessions)} />
                    </>
                  )}
                </Box>

                {canSubmit && (
                  <Box
                    sx={(t) => ({
                      gridColumn: '1 / -1',
                      position: 'sticky',
                      bottom: 0,
                      zIndex: 2,
                      py: 1.5,
                      bgcolor: 'background.default',
                      borderTop: '1.5px dashed',
                      borderColor: palette(t).seam ?? palette(t).divider,
                    })}
                  >
                    <Stack
                      direction={{ xs: 'column', sm: 'row' }}
                      spacing={2}
                      sx={{ alignItems: { sm: 'center' } }}
                    >
                      <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                        {chosen.length
                          ? `${chosen.length} selected: group ${groupList([...chosen].sort((a, b) => a - b))}`
                          : 'No group selected yet.'}
                      </Typography>
                      <FormActions
                        onCancel={() => setSelection({ key: selectedTerm, groups: [] })}
                        cancelLabel="Clear selection"
                        submitLabel="Submit request"
                        loading={saving}
                      />
                    </Stack>
                  </Box>
                )}
              </Box>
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
