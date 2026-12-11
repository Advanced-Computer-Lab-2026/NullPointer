import { useState } from 'react';
import { Box, Button, Chip, Stack, Tooltip } from '@mui/material';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import LinearScaleOutlinedIcon from '@mui/icons-material/LinearScaleOutlined';
import { getErrorMessage } from '../../api/http';
import { exportExamConflicts, listExamConflicts } from '../../api/examSchedules';
import { ROLE_LABELS } from '../../utils/constants';
import { DataTable, SectionCard, StatCard, useNotify } from '../../ui';
import { saveBlob } from '../scheduleActivity/scheduleActivityOptions';
import { TwoLines } from '../../components/StudentCells';
import useLoad from '../dashboard/useLoad';
import { CONFLICT_TYPES, CONFLICTS_PAGE_SIZE, conflictCount, conflictType, formatShortDate, plural } from './examScheduleOptions';

const TILE_ICONS = { clash: ErrorOutlineIcon, sameDay: TodayOutlinedIcon, backToBack: LinearScaleOutlinedIcon };
const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });

const columns = [
  {
    key: 'student',
    header: 'Student',
    render: (row) => (
      <TwoLines
        main={row.fullName ?? '-'}
        sub={
          <>
            <Box component="span" sx={mono}>
              {row.studentId ?? '-'}
            </Box>
            {` · ${ROLE_LABELS[row.studentType] ?? row.studentType ?? '-'}`}
          </>
        }
      />
    ),
  },
  {
    key: 'exams',
    header: 'Exams involved',
    render: (row) => (
      <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 0.75 }}>
        {(row.exams ?? []).map((exam, index) => (
          <Chip
            key={`${exam.courseCode}-${index}`}
            size="small"
            variant="outlined"
            label={`${exam.courseCode} · ${formatShortDate(exam.date)} ${exam.startTime ?? ''}`.trim()}
          />
        ))}
      </Stack>
    ),
  },
];

// The conflict report: one tile per kind (clashes, same day, back to back) that opens its list of students below.
// The type and page are in the URL.
export default function ExamConflictsSection({ schedule, type, page, tileLink, onPageChange }) {
  const current = conflictType(type);
  const params = { type: current.value, page, limit: CONFLICTS_PAGE_SIZE };
  const { data, loading, error, reload } = useLoad(
    () => listExamConflicts(schedule.id, params),
    JSON.stringify({
      id: schedule.id,
      version: schedule.version,
      generatedAt: schedule.generatedAt,
      updatedAt: schedule.updatedAt, // a moved exam changes the conflicts
      ...params,
    }),
  );
  const counted = schedule.summary?.studentsCounted ?? 0;
  const notify = useNotify();
  const [exporting, setExporting] = useState(false);
  // Students with a conflict, all kinds together: nothing to export while it is 0.
  const anyConflict = CONFLICT_TYPES.some((t) => conflictCount(schedule.summary, t) > 0);

  // The whole report (every kind, every page) as one CSV, to share or follow up on.
  const handleExport = async () => {
    setExporting(true);
    try {
      const { blob, fileName } = await exportExamConflicts(schedule.id);
      saveBlob(blob, fileName);
      notify.success('Conflict report exported');
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };
  const exportButton = (
    <Button
      variant="outlined"
      size="small"
      startIcon={<DownloadOutlinedIcon />}
      onClick={handleExport}
      loading={exporting}
      disabled={!anyConflict}
      sx={{ whiteSpace: 'nowrap' }}
    >
      Export conflicts
    </Button>
  );

  return (
    <Box id="exam-conflicts">
      <SectionCard
        icon={ReportProblemOutlinedIcon}
        title="Conflicts"
        description={`${plural(counted, 'student', 'students')} checked. Pick a tile to see who is affected.`}
        actions={
          anyConflict ? (
            exportButton
          ) : (
            <Tooltip title="No conflicts to export">
              <span>{exportButton}</span>
            </Tooltip>
          )
        }
      >
        <Stack spacing={2}>
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' } }}>
            {CONFLICT_TYPES.map((t) => {
              const value = conflictCount(schedule.summary, t);
              const selected = t.value === current.value;
              return (
                <Box
                  key={t.value}
                  aria-current={selected ? 'true' : undefined}
                  sx={{ borderRadius: 1, outline: selected ? 2 : 0, outlineColor: 'secondary.main', outlineOffset: 2 }}
                >
                  <StatCard
                    label={t.label}
                    value={value}
                    hint={t.help}
                    icon={TILE_ICONS[t.value]}
                    tone={value > 0 ? (t.value === 'clash' ? 'error' : 'warning') : 'success'}
                    to={tileLink(t.value)}
                  />
                </Box>
              );
            })}
          </Box>
          <DataTable
            dense
            columns={columns}
            rows={data?.items ?? []}
            getRowId={(row) => row.studentDbId ?? row.studentId}
            loading={loading}
            error={error}
            onRetry={reload}
            meta={data?.meta}
            onPageChange={onPageChange}
            emptyTitle={`No ${current.label.toLowerCase()}`}
            emptyDescription="No student has this conflict."
          />
        </Stack>
      </SectionCard>
    </Box>
  );
}
