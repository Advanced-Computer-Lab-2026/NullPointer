import { useEffect, useState } from 'react';
import {
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { createBachelorProject, getBachelorProject } from '../../api/bachelorProjects';
import {
  ConfirmDialog,
  DetailsList,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import PlaylistAddOutlinedIcon from '@mui/icons-material/PlaylistAddOutlined';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';

const SEASONS = ['Winter', 'Spring']; // the first two entries of TERM_SEASONS (server/src/config/constants.js)
const MAX = { core: 2, humanities: 2 };
const GROUP_LABEL = { core: 'Core courses (up to 2)', humanities: 'Humanities courses (up to 2)' };

// REQ-060: advisors and coordinators add the bachelor project to an eligible student, in Winter or Spring.
export default function BachelorProjectPage() {
  const notify = useNotify();
  // UI revamp: the student hub opens this page with ?studentId=64-10001 to fill the student ID in. Read from the
  // address bar directly, so the page also works where it is rendered without a router (its tests).
  const [code, setCode] = useState(
    () => new URLSearchParams(window.location.search).get('studentId') ?? '',
  );
  const [season, setSeason] = useState('Winter');
  const [selected, setSelected] = useState([]);
  const [view, setView] = useState(null);
  const [fieldError, setFieldError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [lastLookup, setLastLookup] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // keepView: when a reload fails (for example after changing the season), the form on screen stays
  const load = async (studentCode, chosenSeason, keepView = false) => {
    setBusy(true);
    setLoadError('');
    setLastLookup({ code: studentCode, season: chosenSeason, keepView });
    try {
      setView(await getBachelorProject(studentCode, chosenSeason));
    } catch (err) {
      if (!keepView) setView(null);
      setLoadError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // Opened with ?studentId= (Search by ID, the student hub): look the student up at once, once.
  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get('studentId')?.trim();
    if (initial && /^\d{2}-\d{4,5}$/.test(initial))
      Promise.resolve().then(() => load(initial, 'Winter'));
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const retry = () => load(lastLookup.code, lastLookup.season, lastLookup.keepView);

  const find = (event) => {
    event.preventDefault();
    const studentCode = code.trim();
    if (!studentCode) {
      setFieldError('Enter a student ID');
      return;
    }
    setFieldError('');
    setSelected([]);
    load(studentCode, season);
  };

  const changeSeason = (value) => {
    setSeason(value);
    setSelected([]);
    if (view) load(view.student.studentId, value, true);
  };

  const cancel = () => {
    setView(null);
    setSelected([]);
    setLoadError('');
  };

  const toggle = (id) =>
    setSelected((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );

  const create = async () => {
    setBusy(true);
    try {
      await createBachelorProject({
        studentId: view.student.studentId,
        season,
        courseIds: selected,
      });
      notify.success('Bachelor project added');
      setConfirmOpen(false);
      setSelected([]);
      await load(view.student.studentId, season, true);
    } catch (err) {
      setConfirmOpen(false);
      notify.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const options = view?.courseOptions ?? [];
  const countIn = (group) =>
    options.filter((c) => c.group === group && selected.includes(c.id)).length;
  const selectedHours = options
    .filter((c) => selected.includes(c.id))
    .reduce((total, c) => total + c.hours, 0);
  const project = view?.project;

  return (
    <PageContainer maxWidth="md">
      <PageHeader
        title="Bachelor project"
        description="Add the bachelor project to an eligible advising student and choose Winter or Spring."
      />

      <SectionCard>
        <form onSubmit={find} noValidate>
          <Stack spacing={2.5} sx={{ maxWidth: 360 }}>
            <TextField
              label="Student ID"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              error={!!fieldError}
              helperText={fieldError || 'For example 64-10001'}
              autoFocus
            />
            <Button type="submit" variant="contained" disabled={busy}>
              Find student
            </Button>
          </Stack>
        </form>
      </SectionCard>

      {busy && !view && (
        <LoadingState variant="sections" sections={['details', { kind: 'list', rows: 4 }]} />
      )}
      {loadError && <ErrorState message={loadError} onRetry={retry} />}

      {view && (
        <SectionCard icon={PersonOutlinedIcon} title={view.student.fullName}>
          <Stack spacing={2}>
            <DetailsList
              items={[
                { label: 'Student ID', value: view.student.studentId },
                {
                  label: 'Bachelor-project eligibility',
                  value: (
                    <StatusChip status={view.eligibility.eligible ? 'Eligible' : 'Not eligible'} />
                  ),
                },
              ]}
            />
            {!view.eligibility.eligible && (
              <InlineAlert severity="info" title="Why this student is not eligible">
                <Stack spacing={0.5}>
                  {view.eligibility.reasons.map((reason) => (
                    <Typography key={reason} variant="body2">
                      {reason}
                    </Typography>
                  ))}
                </Stack>
              </InlineAlert>
            )}
          </Stack>
        </SectionCard>
      )}

      {project && (
        <SectionCard icon={ScienceOutlinedIcon}
          title="Bachelor project"
          description="This student already has a bachelor project."
        >
          <DetailsList
            items={[
              {
                label: 'Term',
                value: project.term
                  ? `${project.term.season} ${project.term.academicYear}`
                  : project.season,
              },
              {
                label: 'Extra courses',
                value: project.courses.map((c) => c.courseCode).join(', ') || 'None',
              },
              {
                label: 'Extra hours request',
                value: project.extraHours ? (
                  // after approval the settlement says where it stands (awaiting payment choice, paid, ...)
                  <StatusChip
                    status={
                      project.extraHours.settlementStatus ?? project.extraHours.status ?? 'unknown'
                    }
                  />
                ) : (
                  '—'
                ),
              },
            ]}
          />
        </SectionCard>
      )}

      {view && !project && view.eligibility.eligible && (
        <SectionCard icon={PlaylistAddOutlinedIcon}
          title="Add the bachelor project"
          description="The courses you pick are requested as extra hours and follow the extra-hours approval and payment flow."
        >
          <Stack spacing={2.5}>
            <TextField
              select
              label="Taken in"
              value={season}
              onChange={(e) => changeSeason(e.target.value)}
              sx={{ maxWidth: 240 }}
            >
              {SEASONS.map((s) => (
                <MenuItem key={s} value={s}>
                  {s}
                </MenuItem>
              ))}
            </TextField>

            {view.draftMessage && (
              <InlineAlert severity="warning" title="The draft already has courses">
                {view.draftMessage}
              </InlineAlert>
            )}
            {view.optionsMessage && (
              <InlineAlert severity="info">{view.optionsMessage}</InlineAlert>
            )}
            {!view.optionsMessage && options.length === 0 && (
              <InlineAlert severity="info">
                No courses can be picked for {season}. The courses must be offered in that term.
              </InlineAlert>
            )}

            {['core', 'humanities'].map((group) => {
              const list = options.filter((c) => c.group === group);
              if (!list.length) return null;
              return (
                <Stack key={group}>
                  <Typography variant="subtitle2">{GROUP_LABEL[group]}</Typography>
                  {list.map((c) => (
                    <FormControlLabel
                      key={c.id}
                      label={`${c.code} ${c.name} (${c.hours} hours)`}
                      control={
                        <Checkbox
                          checked={selected.includes(c.id)}
                          disabled={!selected.includes(c.id) && countIn(group) >= MAX[group]}
                          onChange={() => toggle(c.id)}
                        />
                      }
                    />
                  ))}
                </Stack>
              );
            })}

            <Typography variant="body2" color="text.secondary">
              Selected: {selected.length} course(s), {selectedHours} hours
            </Typography>

            <Stack direction="row" spacing={1.5}>
              <Button
                variant="contained"
                onClick={() => setConfirmOpen(true)}
                disabled={busy || Boolean(view.draftMessage)}
              >
                Add bachelor project
              </Button>
              <Button onClick={cancel} disabled={busy}>
                Cancel
              </Button>
            </Stack>
          </Stack>
        </SectionCard>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Add the bachelor project?"
        description={`The project is added for ${season}. ${
          selected.length
            ? `${selected.length} course(s) (${selectedHours} hours) are requested as extra hours and need the Coordinator's approval and payment.`
            : 'No extra courses are requested.'
        }`}
        confirmLabel="Add project"
        loading={busy}
        onClose={() => setConfirmOpen(false)}
        onConfirm={create}
      />
    </PageContainer>
  );
}
