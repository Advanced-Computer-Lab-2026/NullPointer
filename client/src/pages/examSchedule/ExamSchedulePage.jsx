import { useEffect, useState } from 'react';
import { Box, Button, MenuItem, Stack, TextField, Tooltip } from '@mui/material';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import PublishOutlinedIcon from '@mui/icons-material/PublishOutlined';
import UnpublishedOutlinedIcon from '@mui/icons-material/UnpublishedOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import LinearScaleOutlinedIcon from '@mui/icons-material/LinearScaleOutlined';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutlined';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import {
  exportExamSchedule,
  getExamSchedule,
  publishExamSchedule,
  unpublishExamSchedule,
} from '../../api/examSchedules';
import { getAssignmentTerms } from '../../api/scheduleAssignments';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatusChip,
  useNotify,
  useUrlListState,
} from '../../ui';
import useLoad from '../dashboard/useLoad';
import { saveBlob } from '../scheduleActivity/scheduleActivityOptions';
import ExamSettingsSection from './ExamSettingsSection';
import ExamTimetableSection from './ExamTimetableSection';
import ExamConflictsSection from './ExamConflictsSection';
import { CONFLICT_TYPES, SCHEDULE_STATUS, conflictCount, conflictType, plural, termLabel } from './examScheduleOptions';

const URL_STATE = { term: '', q: '', conflicts: '' };
const TILE_ICONS = { clash: ErrorOutlineIcon, sameDay: TodayOutlinedIcon, backToBack: LinearScaleOutlinedIcon };

// The terms the Coordinator can pick (the schedule-assignment terms), with the page's own term always included.
function termOptions(terms, current) {
  const list = (terms ?? []).map((t) => ({ id: t._id ?? t.id, academicYear: t.academicYear, season: t.season }));
  if (current && !list.some((t) => t.id === current.id)) list.unshift(current);
  return list;
}

// Quality of the timetable: the three kinds of conflict (each tile opens its list below) and who was counted.
function QualitySection({ schedule, tileLink }) {
  const summary = schedule.summary ?? {};
  const generated = schedule.generatedAt
    ? `Generated ${dayjs(schedule.generatedAt).format('D MMM YYYY, HH:mm')}${
        schedule.generatedBy?.name ? ` by ${schedule.generatedBy.name}` : ''
      }.`
    : undefined;
  return (
    <SectionCard icon={InsightsOutlinedIcon} title="Quality" description={generated}>
      <Stack spacing={2}>
        {schedule.stale && (
          <InlineAlert severity="warning">
            Schedules changed since this timetable was generated. Generate again to include the changes.
          </InlineAlert>
        )}
        {summary.feasible === false && (summary.clashes ?? 0) > 0 && (
          <InlineAlert severity="error" title="Not enough exam slots for a clash-free timetable">
            Some students take more courses than there are exam slots. Add exam days or periods, then generate again.
          </InlineAlert>
        )}
        {summary.seatOverflow > 0 && (
          <InlineAlert severity="warning">
            {`Some periods have more students than seats (${plural(summary.seatOverflow, 'seat', 'seats')} over the limit in total). Add days or periods, or raise the seats per period.`}
          </InlineAlert>
        )}
        <Box
          sx={{
            display: 'grid',
            gap: 2,
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' },
          }}
        >
          {CONFLICT_TYPES.map((type) => {
            const value = conflictCount(summary, type);
            const badTone = type.value === 'clash' ? 'error' : 'warning';
            return (
              <StatCard
                key={type.value}
                label={type.label}
                value={value}
                hint={type.help}
                icon={TILE_ICONS[type.value]}
                tone={value > 0 ? badTone : 'success'}
                to={tileLink(type.value)}
              />
            );
          })}
          <StatCard
            label="Students counted"
            value={summary.studentsCounted ?? 0}
            hint={`${summary.studentsWithoutSchedule ?? 0} without a schedule · ${summary.draftsSkipped ?? 0} advising drafts not counted`}
            icon={PeopleOutlineIcon}
            tone="primary"
          />
        </Box>
      </Stack>
    </SectionCard>
  );
}

// Sprint 3: the Coordinator generates the final exam timetable of a term with as few student conflicts as possible,
// adjusts it (move and pin exams), checks the conflicts, exports it and publishes it to the students.
// The publish confirmation also warns about problems that do not block publishing (clashes ask separately).
function publishWarning(schedule) {
  const summary = schedule?.summary ?? {};
  const notes = ['Students will see their exam dates.'];
  if (schedule?.stale) notes.push('Schedules changed since this timetable was generated, so some students may be missing.');
  if (summary.seatOverflow > 0) notes.push('Some periods have more students than seats.');
  return notes.join(' ');
}

export default function ExamSchedulePage() {
  const notify = useNotify();
  const { values, page, setValue, setPage } = useUrlListState(URL_STATE);
  const termParam = values.term || undefined;
  const { data, loading, error, reload } = useLoad(() => getExamSchedule({ term: termParam }), termParam ?? '');
  const terms = useLoad(() => getAssignmentTerms(), 'terms');
  // The schedule a change returned, shown without reloading the page (only while it belongs to the loaded data).
  const [changed, setChanged] = useState(null);
  const [dialog, setDialog] = useState(null); // 'publish' | 'clashes' | 'unpublish'
  const [clashCount, setClashCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const schedule = changed && changed.base === data ? changed.schedule : data?.schedule;
  const term = data?.term;
  const published = schedule?.status === SCHEDULE_STATUS.PUBLISHED;
  const applySchedule = (next) => setChanged({ base: data, schedule: next });

  // A quality tile opens its conflicts list: scroll to it once the type is in the URL.
  useEffect(() => {
    if (!values.conflicts || !schedule) return;
    document.getElementById('exam-conflicts')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [values.conflicts, schedule]);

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
    return <LoadingState header={{ meta: 1, actions: 3 }} sections={['form', 'stats', 'table']} />;

  const options = termOptions(terms.data, term);
  const exportButton = (
    <Button
      variant="outlined"
      startIcon={<DownloadOutlinedIcon />}
      onClick={handleExport}
      loading={exporting}
      disabled={!schedule}
    >
      Export CSV
    </Button>
  );

  return (
    <PageContainer>
      <PageHeader
        title="Exam schedule"
        description="Generate the final exam timetable with as few student conflicts as possible."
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
              sx={{ minWidth: 200 }}
            >
              {options.map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {termLabel(t)}
                </MenuItem>
              ))}
            </TextField>
            {schedule ? (
              exportButton
            ) : (
              <Tooltip title="Nothing to export">
                <Box component="span" sx={{ display: 'flex', '& > .MuiButton-root': { flex: 1 } }}>
                  {exportButton}
                </Box>
              </Tooltip>
            )}
            {schedule &&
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

      <ExamSettingsSection
        key={`${term?.id}-${schedule?.id ?? 'none'}-${schedule?.generatedAt ?? ''}-${schedule?.status ?? ''}`}
        termId={term?.id}
        schedule={schedule}
        defaults={data.defaults}
        onGenerated={applySchedule}
      />

      {schedule ? (
        <>
          <QualitySection schedule={schedule} tileLink={tileLink} />
          <ExamTimetableSection
            schedule={schedule}
            search={values.q}
            onSearch={(v) => setValue('q', v)}
            onChanged={applySchedule}
          />
          <ExamConflictsSection
            schedule={schedule}
            type={conflictType(values.conflicts).value}
            page={page}
            onTypeChange={(v) => setValue('conflicts', v)}
            onPageChange={setPage}
          />
        </>
      ) : (
        <SectionCard icon={EventNoteOutlinedIcon} title="Timetable">
          <EmptyState
            icon={EventNoteOutlinedIcon}
            title="No exam timetable yet"
            description="Pick the exam dates and periods, then generate the timetable."
          />
        </SectionCard>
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
