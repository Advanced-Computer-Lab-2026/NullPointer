import { useState } from 'react';
import { Box, Button, MenuItem, Stack, TextField, Tooltip } from '@mui/material';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import PublishOutlinedIcon from '@mui/icons-material/PublishOutlined';
import UnpublishedOutlinedIcon from '@mui/icons-material/UnpublishedOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import { getErrorMessage } from '../../api/http';
import {
  exportExamSchedule,
  getExamSchedule,
  getExamTerms,
  publishExamSchedule,
  unpublishExamSchedule,
} from '../../api/examSchedules';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  StatusChip,
  useNotify,
  useUrlListState,
} from '../../ui';
import useLoad from '../dashboard/useLoad';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { saveBlob } from '../scheduleActivity/scheduleActivityOptions';
import ExamSettingsDialog from './ExamSettingsDialog';
import ExamTimetableSection from './ExamTimetableSection';
import ExamConflictsSection from './ExamConflictsSection';
import { SCHEDULE_STATUS, conflictType, plural, settingsSummary, termLabel } from './examScheduleOptions';

const URL_STATE = { term: '', q: '', conflicts: '' };

// Every term (newest first), with the page's own term always included.
function termOptions(terms, current) {
  const list = (terms ?? []).map((t) => ({ id: t._id ?? t.id, academicYear: t.academicYear, season: t.season }));
  if (current && !list.some((t) => t.id === current.id)) list.unshift(current);
  return list;
}

// Only the problems that need an action: shown above the sections, nothing when the timetable is fine.
function ScheduleAlerts({ schedule }) {
  const summary = schedule.summary ?? {};
  return (
    <>
      {schedule.stale && (
        <InlineAlert severity="warning">
          Schedules changed since this timetable was generated. Generate again to include the changes.
        </InlineAlert>
      )}
      {summary.feasible === false && (summary.clashes ?? 0) > 0 && (
        <InlineAlert severity="error" title="Not enough exam slots for a clash-free timetable">
          Add exam days or periods, then generate again.
        </InlineAlert>
      )}
      {summary.seatOverflow > 0 && (
        <InlineAlert severity="warning">
          {`${plural(summary.seatOverflow, 'student has', 'students have')} no seat. Add rooms, days or periods, then generate again.`}
        </InlineAlert>
      )}
    </>
  );
}

// The publish confirmation also warns about problems that do not block publishing (clashes ask separately).
function publishWarning(schedule) {
  const summary = schedule?.summary ?? {};
  const notes = ['Students will see their exam dates and rooms, and each of them gets a notification.'];
  if (schedule?.stale) notes.push('Some newer schedules are not included.');
  if (summary.seatOverflow > 0) notes.push('Some students have no seat.');
  return notes.join(' ');
}

// Sprint 3: final exam timetable. The header holds the term, the exam period summary and the actions; below it only
// what needs a decision: alerts, the conflict report, then the timetable the Coordinator adjusts and publishes.
export default function ExamSchedulePage() {
  const notify = useNotify();
  const { user } = useAuth() ?? {};
  // The Administrator sets the period and rooms and generates; only the Coordinator moves exams and publishes.
  const isCoordinator = user?.role === ROLES.COORDINATOR;
  const { values, page, setValue, setPage } = useUrlListState(URL_STATE);
  const termParam = values.term || undefined;
  const { data, loading, error, reload } = useLoad(() => getExamSchedule({ term: termParam }), termParam ?? '');
  const terms = useLoad(() => getExamTerms(), 'terms');
  // The schedule a change returned, shown without reloading the page (only while it belongs to the loaded data).
  const [changed, setChanged] = useState(null);
  const [dialog, setDialog] = useState(null); // 'settings' | 'publish' | 'clashes' | 'unpublish'
  const [clashCount, setClashCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const schedule = changed && changed.base === data ? changed.schedule : data?.schedule;
  const term = data?.term;
  const published = schedule?.status === SCHEDULE_STATUS.PUBLISHED;
  const applySchedule = (next) => setChanged({ base: data, schedule: next });

  const tileLink = (type) => {
    const next = new URLSearchParams();
    if (values.term) next.set('term', values.term);
    if (values.q) next.set('q', values.q);
    next.set('conflicts', type);
    return { search: `?${next.toString()}` };
  };

  const publish = async (acceptClashes) => {
    setBusy(true);
    try {
      const next = await publishExamSchedule(schedule.id, acceptClashes ? { acceptClashes: true } : {});
      setDialog(null);
      notify.success('Exam timetable published. Students can see their exam dates.');
      applySchedule(next);
    } catch (err) {
      // Only the "has N clashes" 409 asks for confirmation; "already published" or "changed meanwhile" is an error.
      const message = err?.response?.data?.message ?? '';
      if (err?.response?.status === 409 && !acceptClashes && /clash/i.test(message)) {
        const count = /(\d+) clash/.exec(message)?.[1];
        setClashCount(Number(count ?? err.response.data?.details?.clashes ?? schedule.summary?.clashes ?? 0));
        setDialog('clashes');
      } else {
        setDialog(null);
        notify.error(getErrorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const unpublish = async () => {
    setBusy(true);
    try {
      const next = await unpublishExamSchedule(schedule.id);
      setDialog(null);
      notify.success('Exam timetable unpublished');
      applySchedule(next);
    } catch (err) {
      setDialog(null);
      notify.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const { blob, fileName } = await exportExamSchedule(schedule.id);
      saveBlob(blob, fileName);
      notify.success('Exam timetable exported');
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  if (error) return <ErrorState title="Could not load the exam timetable" message={error} onRetry={reload} />;
  if (loading || !data)
    return <LoadingState header={{ meta: 1, actions: 3 }} sections={['stats', 'table']} />;

  const options = termOptions(terms.data, term);
  const settingsButton = (
    <Button
      variant={schedule ? 'outlined' : 'contained'}
      startIcon={<TuneOutlinedIcon />}
      onClick={() => setDialog('settings')}
      disabled={published}
    >
      {schedule ? 'Generate again' : 'Generate timetable'}
    </Button>
  );

  return (
    <PageContainer>
      <PageHeader
        title="Exam schedule"
        description={settingsSummary(schedule?.settings) || 'Set the exam period and rooms, then generate a clash-free timetable.'}
        meta={schedule ? <StatusChip status={schedule.status} /> : undefined}
        actions={
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{ alignItems: { sm: 'center' }, width: { xs: '100%', sm: 'auto' }, '& .MuiButton-root': { whiteSpace: 'nowrap', flexShrink: 0 } }}
          >
            <TextField
              select
              size="small"
              label="Term"
              value={term?.id ?? ''}
              onChange={(e) => setValue('term', e.target.value)}
              sx={{ minWidth: 180 }}
            >
              {options.map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {termLabel(t)}
                </MenuItem>
              ))}
            </TextField>
            {published ? (
              <Tooltip title={isCoordinator ? 'Unpublish to change it' : 'Published. The Coordinator can unpublish it.'}>
                <Box component="span" sx={{ display: 'flex', '& > .MuiButton-root': { flex: 1 } }}>
                  {settingsButton}
                </Box>
              </Tooltip>
            ) : (
              settingsButton
            )}
            {schedule && (
              <Button variant="outlined" startIcon={<DownloadOutlinedIcon />} onClick={handleExport} loading={exporting}>
                Export CSV
              </Button>
            )}
            {schedule &&
              isCoordinator &&
              (published ? (
                <Button variant="outlined" startIcon={<UnpublishedOutlinedIcon />} onClick={() => setDialog('unpublish')}>
                  Unpublish
                </Button>
              ) : (
                <Button variant="contained" startIcon={<PublishOutlinedIcon />} onClick={() => setDialog('publish')}>
                  Publish
                </Button>
              ))}
          </Stack>
        }
      />

      {schedule ? (
        <>
          <ScheduleAlerts schedule={schedule} />
          <ExamConflictsSection
            schedule={schedule}
            type={conflictType(values.conflicts).value}
            page={page}
            tileLink={tileLink}
            onPageChange={setPage}
          />
          <ExamTimetableSection
            schedule={schedule}
            search={values.q}
            onSearch={(v) => setValue('q', v)}
            onChanged={applySchedule}
            canEdit={isCoordinator}
          />
        </>
      ) : (
        <EmptyState
          icon={EventNoteOutlinedIcon}
          title="No exam timetable yet"
          description="Set the exam period and rooms, then generate the timetable."
          action={
            <Button variant="outlined" startIcon={<TuneOutlinedIcon />} onClick={() => setDialog('settings')}>
              Set exam period and rooms
            </Button>
          }
        />
      )}

      {dialog === 'settings' && (
        <ExamSettingsDialog
          termId={term?.id}
          schedule={schedule}
          defaults={data.defaults}
          onClose={() => setDialog(null)}
          onGenerated={(next) => {
            setDialog(null);
            applySchedule(next);
          }}
        />
      )}
      <ConfirmDialog
        open={dialog === 'publish'}
        title="Publish the exam timetable?"
        description={publishWarning(schedule)}
        confirmLabel="Publish"
        loading={busy}
        onClose={() => setDialog(null)}
        onConfirm={() => publish(false)}
      />
      <ConfirmDialog
        open={dialog === 'clashes'}
        title="Publish with clashes?"
        description={`This timetable has ${plural(clashCount, 'clash', 'clashes')}. Publish anyway?`}
        confirmLabel="Publish anyway"
        tone="error"
        loading={busy}
        onClose={() => setDialog(null)}
        onConfirm={() => publish(true)}
      />
      <ConfirmDialog
        open={dialog === 'unpublish'}
        title="Unpublish the exam timetable?"
        description="Students will no longer see their exam dates until you publish again."
        confirmLabel="Unpublish"
        loading={busy}
        onClose={() => setDialog(null)}
        onConfirm={unpublish}
      />
    </PageContainer>
  );
}
