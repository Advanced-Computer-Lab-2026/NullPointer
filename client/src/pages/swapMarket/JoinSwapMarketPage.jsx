import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  ButtonBase,
  Checkbox,
  Chip,
  FormControlLabel,
  FormHelperText,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import CloseIcon from '@mui/icons-material/Close';
import AddIcon from '@mui/icons-material/Add';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import FormatListNumberedIcon from '@mui/icons-material/FormatListNumbered';
import CalendarViewWeekOutlinedIcon from '@mui/icons-material/CalendarViewWeekOutlined';
import { getErrorMessage } from '../../api/http';
import { getFieldErrors } from '../../utils/formErrors';
import { getSwapTerms } from '../../api/swapDestinations';
import {
  getEligibleSwapGroups,
  getMySwapEntry,
  joinSwapMarket,
  updateMySwapEntry,
} from '../../api/swapMarket';
import WeeklySchedule from '../../components/WeeklySchedule';
import { toScheduleSessions } from '../../utils/swapSessions';
import {
  EmptyState,
  ErrorState,
  FormActions,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  useNotify,
  useUrlListState,
} from '../../ui';
import { palette } from '../../ui/themeVars';
import useLoad from '../dashboard/useLoad';
import { MAX_CHOICES, groupLabel, move, termLabel, weekHint, when } from './studentSwapOptions';

// Loads what the form needs for one term: the eligible groups and my entry in that term (if any).
async function loadTerm(term) {
  const [groups, entry] = await Promise.all([
    getEligibleSwapGroups(term),
    getMySwapEntry({ term }),
  ]);
  return { groups, entry };
}

// One eligible group: the row opens its week on the right, the button adds it to the ranking.
function GroupRow({ group, viewed, onView, action }) {
  return (
    <Box
      sx={(t) => ({
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        pl: 1.5,
        pr: 1,
        borderRadius: 1,
        border: '1px solid',
        borderColor: viewed ? palette(t).primary.main : 'divider',
        bgcolor: 'background.paper',
      })}
    >
      <ButtonBase
        onClick={onView}
        aria-pressed={viewed}
        aria-label={`View the week of ${groupLabel(group)}`}
        sx={{ flex: 1, justifyContent: 'flex-start', textAlign: 'left', py: 1.1, minWidth: 0 }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600, fontSize: 14 }} noWrap>
            {groupLabel(group)}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
            {weekHint(group.sessions)}
          </Typography>
        </Box>
      </ButtonBase>
      {action}
    </Box>
  );
}

// Sprint 3, Smart Swap Marketplace, SM-01 and SM-02. The student ranks 1 to 3 groups with exactly their courses
// (the REQ-034 groups, own group excluded), ticks "switch me without asking" per group and joins. With a searching
// entry the same page edits it. Every group's full week can be opened before submitting. Matching runs as soon as the
// entry is saved, so the student lands on "My swap" with Searching or Match found.
export default function JoinSwapMarketPage() {
  const notify = useNotify();
  const navigate = useNavigate();
  const { values, setValue } = useUrlListState({ term: '' });
  const [draft, setDraft] = useState({ key: '', choices: [] });
  const [viewed, setViewed] = useState({ key: '', templateId: 'current' });
  const [fieldError, setFieldError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const terms = useLoad(getSwapTerms, 'swap-terms');
  const termList = terms.data ?? [];
  const termId = termList.find((t) => t._id === values.term)?._id ?? termList[0]?._id ?? '';
  const details = useLoad(() => loadTerm(termId), `swap-join:${termId}`, { skip: !termId });

  const groups = details.data?.groups ?? null;
  const entry = details.data?.entry ?? null;
  const editing = entry?.status === 'searching';
  const onHold = entry?.status === 'on_hold';
  const destinations = groups?.destinations ?? [];
  const byTemplate = new Map(destinations.map((g) => [g.templateId, g]));

  // The ranking belongs to one term and one version of the entry; it starts from the saved ranking when editing.
  const draftKey = `${termId}|${entry?._id ?? 'new'}|${entry?.updatedAt ?? ''}`;
  const saved = editing
    ? entry.preferences
        .filter((p) => byTemplate.has(p.templateId))
        .map((p) => ({ templateId: p.templateId, autoAccept: p.autoAccept }))
    : [];
  const choices = draft.key === draftKey ? draft.choices : saved;
  const setChoices = (next) => {
    setDraft({ key: draftKey, choices: next });
    setFieldError('');
  };

  let blocker = null;
  if (groups?.deadlinePassed) blocker = 'deadline';
  else if (onHold) blocker = 'onHold';
  else if (groups?.hasOpenSwapRequest) blocker = 'openRequest';
  else if (groups && !groups.scheduleProcessed) blocker = 'notProcessed';
  else if (groups && destinations.length === 0) blocker = 'noGroups';
  const canEdit = Boolean(groups) && !blocker;

  const viewedKey = viewed.key === termId ? viewed.templateId : 'current';
  const viewedGroup = byTemplate.get(viewedKey) ?? groups?.currentGroup ?? null;
  const view = (templateId) => setViewed({ key: termId, templateId });

  const add = (templateId) => {
    if (choices.length >= MAX_CHOICES || choices.some((c) => c.templateId === templateId)) return;
    setChoices([...choices, { templateId, autoAccept: false }]);
    view(templateId);
  };

  const submit = async (event) => {
    event.preventDefault();
    setFormError('');
    if (choices.length === 0) {
      setFieldError('Add at least one group to your ranking');
      return;
    }
    setSaving(true);
    try {
      const result = editing
        ? await updateMySwapEntry({ preferences: choices })
        : await joinSwapMarket({ term: termId, preferences: choices });
      const matched = result?.displayStatus === 'match_found';
      let message = 'You joined the swap marketplace. We are searching for a match';
      if (editing) message = 'Your groups were saved. We keep searching for a match';
      if (matched) message = 'A match was found. Open it to confirm or decline';
      notify.success(message);
      navigate('/swap-market');
    } catch (error) {
      const errors = getFieldErrors(error);
      if (errors.preferences) setFieldError(errors.preferences);
      else setFormError(getErrorMessage(error));
      notify.error(
        errors.preferences ? 'Could not save. Check your ranking.' : getErrorMessage(error),
      );
    } finally {
      setSaving(false);
    }
  };

  if (terms.loading) {
    return <LoadingState header={{ meta: 2 }} sections={['list', 'timetable']} />;
  }

  const currentGroup = groups?.currentGroup;
  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title={editing ? 'Edit my swap groups' : 'Join the swap marketplace'}
        description="Rank up to three groups you would move to. We look for a direct swap or a three-student switch and ask you before anything changes."
        meta={
          groups ? (
            <>
              <Chip size="small" variant="outlined" label={termLabel(groups.term)} />
              {currentGroup && (
                <Chip
                  size="small"
                  variant="outlined"
                  label={`Your group: ${currentGroup.groupNumber}`}
                />
              )}
              <Chip
                size="small"
                variant="outlined"
                label={`Swap deadline ${when(groups.term.swapDeadline)}`}
              />
            </>
          ) : null
        }
        actions={
          termList.length > 1 ? (
            <TextField
              select
              size="small"
              label="Term"
              value={termId}
              onChange={(e) => setValue('term', e.target.value)}
              sx={{ minWidth: 220 }}
            >
              {termList.map((t) => (
                <MenuItem key={t._id} value={t._id}>
                  {termLabel(t)} (Group {t.groupNumber})
                </MenuItem>
              ))}
            </TextField>
          ) : null
        }
      />

      {terms.error && (
        <ErrorState title="Could not load your terms" message={terms.error} onRetry={terms.reload} />
      )}

      {!terms.error && termList.length === 0 && (
        <EmptyState
          title="No schedule to swap yet"
          description="The swap marketplace needs a processed schedule. You can join once your Coordinator assigns you to a group."
        />
      )}

      {details.loading && <LoadingState variant="sections" sections={['list', 'timetable']} />}
      {details.error && (
        <ErrorState
          title="Could not load this term"
          message={details.error}
          onRetry={details.reload}
        />
      )}

      {blocker === 'deadline' && (
        <InlineAlert severity="warning" title="The swap deadline has passed">
          Swaps for {termLabel(groups.term)} closed on {when(groups.term.swapDeadline)}. You can no
          longer join or change your groups.
        </InlineAlert>
      )}
      {blocker === 'onHold' && (
        <InlineAlert
          severity="info"
          title="Your entry is part of a match"
          action={
            <Button component={RouterLink} to="/swap-market" size="small">
              Open my swap
            </Button>
          }
        >
          While a match waits for confirmations your groups cannot change. You can confirm,
          decline or withdraw from My swap.
        </InlineAlert>
      )}
      {blocker === 'openRequest' && (
        <InlineAlert
          severity="info"
          title="You have an open swap request"
          action={
            <Button component={RouterLink} to="/swap-requests" size="small">
              Open my swap requests
            </Button>
          }
        >
          A student can either have a manual swap request or be in the marketplace. Withdraw your
          request first if you want the system to find a match for you.
        </InlineAlert>
      )}
      {blocker === 'notProcessed' && (
        <InlineAlert severity="info" title="Your schedule is not processed yet">
          You can join once your schedule for {termLabel(groups.term)} is processed.
        </InlineAlert>
      )}
      {blocker === 'noGroups' && (
        <EmptyState
          title="No group to swap with"
          description="No other group in this term has exactly your courses, so the marketplace cannot find you a swap."
        />
      )}

      {groups && currentGroup && (
        <Box
          component="form"
          onSubmit={submit}
          noValidate
          sx={{
            display: 'grid',
            gap: 3,
            gridTemplateColumns: { xs: '1fr', lg: '380px minmax(0, 1fr)' },
            alignItems: 'start',
          }}
        >
          <Stack spacing={3}>
            {canEdit && (
              <SectionCard
                icon={FormatListNumberedIcon}
                title="Your ranking"
                description="1 is the group you want most. Tick a group to switch without being asked when it comes up."
              >
                <Stack spacing={1} role="list" aria-label="Your ranked groups">
                  {formError && <InlineAlert severity="error">{formError}</InlineAlert>}
                  {choices.length === 0 && (
                    <Typography variant="body2" color="text.secondary">
                      No group yet. Add one from the list below.
                    </Typography>
                  )}
                  {choices.map((choice, index) => {
                    const group = byTemplate.get(choice.templateId);
                    const label = groupLabel(group);
                    return (
                      <Box
                        key={choice.templateId}
                        role="listitem"
                        sx={{
                          border: '1px solid',
                          borderColor: 'divider',
                          borderRadius: 1,
                          px: 1.5,
                          py: 1,
                        }}
                      >
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                          <Chip size="small" color="primary" label={`#${index + 1}`} />
                          <ButtonBase
                            onClick={() => view(choice.templateId)}
                            aria-label={`View the week of ${label}`}
                            sx={{ flex: 1, justifyContent: 'flex-start', minWidth: 0 }}
                          >
                            <Typography sx={{ fontWeight: 600, fontSize: 14 }} noWrap>
                              {label}
                            </Typography>
                          </ButtonBase>
                          <Tooltip title="Move up">
                            <span>
                              <IconButton
                                size="small"
                                aria-label={`Move ${label} up`}
                                disabled={index === 0}
                                onClick={() => setChoices(move(choices, index, -1))}
                              >
                                <ArrowUpwardIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                          <Tooltip title="Move down">
                            <span>
                              <IconButton
                                size="small"
                                aria-label={`Move ${label} down`}
                                disabled={index === choices.length - 1}
                                onClick={() => setChoices(move(choices, index, 1))}
                              >
                                <ArrowDownwardIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                          <Tooltip title="Remove">
                            <IconButton
                              size="small"
                              aria-label={`Remove ${label}`}
                              onClick={() =>
                                setChoices(choices.filter((_, i) => i !== index))
                              }
                            >
                              <CloseIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </Stack>
                        <FormControlLabel
                          sx={{ ml: 0.5, mt: 0.5 }}
                          control={
                            <Checkbox
                              size="small"
                              checked={choice.autoAccept}
                              onChange={(e) =>
                                setChoices(
                                  choices.map((c, i) =>
                                    i === index ? { ...c, autoAccept: e.target.checked } : c,
                                  ),
                                )
                              }
                            />
                          }
                          label={
                            <Typography variant="body2">
                              If this group comes up, switch me without asking
                            </Typography>
                          }
                        />
                      </Box>
                    );
                  })}
                  <FormHelperText error={Boolean(fieldError)} sx={{ mx: 0.5 }}>
                    {fieldError ||
                      `${choices.length} of ${MAX_CHOICES} chosen. You can change them while we search.`}
                  </FormHelperText>
                  <FormActions
                    onCancel={() => navigate('/swap-market')}
                    submitLabel={editing ? 'Save changes' : 'Join marketplace'}
                    loading={saving}
                  />
                </Stack>
              </SectionCard>
            )}

            <SectionCard
              icon={GroupsOutlinedIcon}
              title="Groups with exactly your courses"
              description="Select a group to see its week."
            >
              <Stack spacing={1}>
                <GroupRow
                  group={{ ...currentGroup, major: undefined }}
                  viewed={viewedKey === 'current'}
                  onView={() => view('current')}
                  action={<Chip size="small" variant="outlined" label="Your group" />}
                />
                {destinations.map((group) => {
                  const chosen = choices.some((c) => c.templateId === group.templateId);
                  return (
                    <GroupRow
                      key={group.templateId}
                      group={group}
                      viewed={viewedKey === group.templateId}
                      onView={() => view(group.templateId)}
                      action={
                        canEdit ? (
                          <Button
                            size="small"
                            startIcon={<AddIcon />}
                            disabled={chosen || choices.length >= MAX_CHOICES}
                            onClick={() => add(group.templateId)}
                            aria-label={`Add ${groupLabel(group)}`}
                          >
                            {chosen ? 'Added' : 'Add'}
                          </Button>
                        ) : null
                      }
                    />
                  );
                })}
              </Stack>
            </SectionCard>
          </Stack>

          <SectionCard
            icon={CalendarViewWeekOutlinedIcon}
            title={
              viewedGroup === currentGroup
                ? `Your group ${currentGroup.groupNumber} (current)`
                : groupLabel(viewedGroup)
            }
            description="Every lecture, tutorial and lab of the group. A swap moves your whole schedule."
          >
            {viewedGroup && <WeeklySchedule sessions={toScheduleSessions(viewedGroup.sessions)} />}
          </SectionCard>
        </Box>
      )}
    </PageContainer>
  );
}
