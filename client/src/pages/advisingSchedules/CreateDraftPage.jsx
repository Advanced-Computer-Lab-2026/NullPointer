import { useEffect, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { Box, Button, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import NoteAddOutlinedIcon from '@mui/icons-material/NoteAddOutlined';
import EditCalendarOutlinedIcon from '@mui/icons-material/EditCalendarOutlined';
import { getDraftSetup, createDraft } from '../../api/advisingSchedules';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import {
  DetailsList,
  EmptyState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';

const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/; // same rule as the server, for example 64-10001
const DATE_TIME = 'D MMM YYYY, HH:mm';
const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono, fontWeight: 600 });

const STATUS_LABELS = {
  draft: 'Draft',
  ready_for_review: 'Ready for Student Review',
  processed: 'Processed',
};

// One submitted preference in plain words, for example "Desired day off: Tuesday".
function describePreference(p) {
  const on = p.day ? ` on ${p.day}` : '';
  switch (p.type) {
    case 'desiredDayOff':
      return `Desired day off: ${p.day}`;
    case 'preferredDay':
      return `Preferred day: ${p.day}`;
    case 'avoidedDay':
      return `Avoid ${p.day}`;
    case 'preferredTimeRange':
      return `Preferred time ${p.startTime}–${p.endTime}${on}`;
    case 'avoidedTimeRange':
      return `Avoid ${p.startTime}–${p.endTime}${on}`;
    case 'preferredGroup': {
      const target = [p.courseCode, p.slotType].filter(Boolean).join(' ');
      return `Preferred group ${p.groupNumber}${target ? ` for ${target}` : ''}`;
    }
    default:
      return p.type;
  }
}

function StudentSection({ setup }) {
  const { student, term, isOpen } = setup;
  return (
    <SectionCard icon={PersonOutlinedIcon}
      title={student.fullName}
      description={`${student.studentId} · ${student.email}`}
      actions={
        term && (
          <StatusChip
            status={isOpen ? 'open' : 'closed'}
            label={isOpen ? 'Advising open' : 'Advising closed'}
          />
        )
      }
    >
      <DetailsList
        columns={3}
        items={[
          { label: 'Major', value: student.major },
          { label: 'Semester', value: student.currentSemester },
          { label: 'Advisor', value: student.advisor?.fullName },
          { label: 'Term', value: term ? `${term.season} ${term.academicYear}` : 'None open' },
          {
            label: 'Advising deadline',
            value: term ? dayjs(term.advisingDeadline).format(DATE_TIME) : null,
          },
        ]}
      />
    </SectionCard>
  );
}

// REQ-062: the student's submitted preferences are shown while the draft is created.
function PreferencesSection({ preferences, disclaimer }) {
  return (
    <SectionCard icon={TuneOutlinedIcon}
      title="Scheduling preferences"
      description={
        preferences
          ? `Highest priority first. Last updated ${dayjs(preferences.updatedAt ?? preferences.submittedAt).format(DATE_TIME)}.`
          : 'This student has not submitted preferences. You can still create the draft.'
      }
    >
      {preferences?.items.length > 0 && (
        <Stack component="ol" spacing={1} sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {preferences.items.map((p) => (
            <Stack
              component="li"
              key={p.priority}
              direction="row"
              spacing={1.5}
              sx={{ alignItems: 'baseline' }}
            >
              <Typography sx={(t) => ({ ...mono(t), color: 'text.secondary', minWidth: 28 })}>
                {String(p.priority).padStart(2, '0')}
              </Typography>
              <Typography>{describePreference(p)}</Typography>
            </Stack>
          ))}
        </Stack>
      )}
      {preferences?.note && (
        <InlineAlert severity="info" title="Student note" sx={{ mt: 2 }}>
          {preferences.note}
        </InlineAlert>
      )}
      <Typography variant="caption" color="textSecondary" component="p" sx={{ mt: 2 }}>
        {disclaimer}
      </Typography>
    </SectionCard>
  );
}

// REQ-062: an Advisor or Coordinator creates an open draft schedule for an advising student.
export default function CreateDraftPage() {
  const { user } = useAuth();
  const notify = useNotify();
  // UI revamp: the student hub opens this page with ?studentId=64-10001, which looks the student up at once.
  const [searchParams] = useSearchParams();
  const [initialId] = useState(() => {
    const value = searchParams.get('studentId')?.trim() ?? '';
    return STUDENT_ID_PATTERN.test(value) ? value : '';
  });
  const [studentId, setStudentId] = useState(initialId);
  const [state, setState] = useState({ loading: Boolean(initialId), setup: null, error: '' });

  useEffect(() => {
    if (!initialId) return undefined;
    let active = true;
    getDraftSetup(initialId)
      .then((setup) => active && setState({ loading: false, setup, error: '' }))
      .catch(
        (err) => active && setState({ loading: false, setup: null, error: getErrorMessage(err) }),
      );
    return () => {
      active = false;
    };
  }, [initialId]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const trimmed = studentId.trim();
  const invalid = trimmed !== '' && !STUDENT_ID_PATTERN.test(trimmed);
  const isAdvisor = user.role === ROLES.ADVISOR;

  async function handleSearch(e) {
    e.preventDefault();
    if (!trimmed || invalid) return;
    setState({ loading: true, setup: null, error: '' });
    setCreateError('');
    try {
      setState({ loading: false, setup: await getDraftSetup(trimmed), error: '' });
    } catch (err) {
      setState({ loading: false, setup: null, error: getErrorMessage(err) });
    }
  }

  async function handleCreate() {
    const { setup } = state;
    setCreating(true);
    setCreateError('');
    try {
      const updated = await createDraft(setup.student.studentId);
      setState((s) => ({ ...s, setup: updated }));
      notify.success('Draft created. Continue editing it to add courses and slots.');
    } catch (err) {
      setCreateError(getErrorMessage(err));
      notify.error(getErrorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  const { loading, setup, error } = state;
  const schedule = setup?.schedule;
  const canCreate = setup && setup.term && setup.isOpen && !schedule;

  return (
    <PageContainer>
      <PageHeader
        title="Advising schedules"
        description={
          isAdvisor
            ? 'Create a draft schedule for one of your advising students.'
            : 'Create a draft schedule for any advising student.'
        }
      />

      <SectionCard icon={PersonSearchOutlinedIcon} title="Find a student">
        <Stack
          component="form"
          onSubmit={handleSearch}
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ alignItems: 'flex-start' }}
        >
          <TextField
            label="Student ID"
            placeholder="64-10001"
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            error={invalid}
            helperText={invalid ? 'Student IDs look like 64-10001' : 'For example 64-10001'}
            sx={{ width: { xs: '100%', sm: 320 } }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon color="action" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Button
            type="submit"
            variant="contained"
            disabled={!trimmed || invalid}
            loading={loading}
            startIcon={<PersonSearchOutlinedIcon />}
            sx={{ mt: { sm: 1 } }}
          >
            Find student
          </Button>
        </Stack>
      </SectionCard>

      {loading && (
        <LoadingState variant="sections" sections={['details', { kind: 'list', rows: 3 }]} />
      )}

      {error && (
        <InlineAlert severity="warning" title="Could not find the student">
          {error}
        </InlineAlert>
      )}

      {!loading && !error && !setup && (
        <EmptyState
          icon={PersonSearchOutlinedIcon}
          title="No student selected"
          description="Enter an advising student's ID to see their details and preferences."
        />
      )}

      {setup && (
        <>
          <StudentSection setup={setup} />
          <PreferencesSection preferences={setup.preferences} disclaimer={setup.disclaimer} />

          <SectionCard icon={EditCalendarOutlinedIcon}
            title="Draft schedule"
            actions={
              schedule ? (
                // REQ-074: continue editing the saved draft
                <Button
                  component={RouterLink}
                  to={`/advising-schedules/${setup.student.studentId}/draft`}
                  variant="contained"
                  startIcon={<EditCalendarOutlinedIcon />}
                >
                  {schedule.status === 'draft' ? 'Continue editing' : 'Open schedule'}
                </Button>
              ) : (
                <Button
                  variant="contained"
                  startIcon={<NoteAddOutlinedIcon />}
                  onClick={handleCreate}
                  disabled={!canCreate}
                  loading={creating}
                >
                  Create draft
                </Button>
              )
            }
          >
            {createError && (
              <InlineAlert severity="error" sx={{ mb: 2 }}>
                {createError}
              </InlineAlert>
            )}
            {schedule ? (
              <Stack
                direction="row"
                useFlexGap
                spacing={1.5}
                sx={{ alignItems: 'center', flexWrap: 'wrap' }}
              >
                {/* REQ-082: a reopened draft is labelled like in the draft editor */}
                <StatusChip
                  status={schedule.reopened ? 'reopened' : schedule.status}
                  label={
                    schedule.reopened
                      ? 'Reopened draft'
                      : (STATUS_LABELS[schedule.status] ?? schedule.status)
                  }
                />
                <Typography color="textSecondary">
                  {schedule.entryCount} assigned {schedule.entryCount === 1 ? 'slot' : 'slots'} ·
                  created {dayjs(schedule.createdAt).format(DATE_TIME)}
                </Typography>
              </Stack>
            ) : (
              <Box>
                <Typography color="textSecondary">
                  {!setup.term
                    ? 'No term is open for advising, so a draft cannot be created.'
                    : setup.isOpen
                      ? `No schedule yet for ${setup.term.season} ${setup.term.academicYear}.`
                      : 'The advising deadline has passed, so a draft can no longer be created.'}
                </Typography>
              </Box>
            )}
          </SectionCard>
        </>
      )}
    </PageContainer>
  );
}
