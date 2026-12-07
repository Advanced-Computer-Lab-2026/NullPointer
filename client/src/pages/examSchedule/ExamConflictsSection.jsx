import { Box, Chip, Stack, ToggleButton, ToggleButtonGroup } from '@mui/material';
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined';
import { listExamConflicts } from '../../api/examSchedules';
import { ROLE_LABELS } from '../../utils/constants';
import { DataTable, SectionCard } from '../../ui';
import { TwoLines } from '../../components/StudentCells';
import useLoad from '../dashboard/useLoad';
import { CONFLICT_TYPES, CONFLICTS_PAGE_SIZE, conflictCount, conflictType, formatShortDate } from './examScheduleOptions';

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

// The students affected by one kind of conflict (clashes, same day, back to back), one page at a time. The type and
// page are in the URL, so the quality tiles can link straight here.
export default function ExamConflictsSection({ schedule, type, page, onTypeChange, onPageChange }) {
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

  return (
    <Box id="exam-conflicts">
      <SectionCard
        icon={ReportProblemOutlinedIcon}
        title="Conflicts"
        description={`${current.help}.`}
        actions={
          <ToggleButtonGroup
            exclusive
            size="small"
            value={current.value}
            onChange={(_event, value) => value && onTypeChange(value)}
            aria-label="Conflict type"
          >
            {CONFLICT_TYPES.map((t) => (
              <ToggleButton key={t.value} value={t.value}>
                {`${t.label} (${conflictCount(schedule.summary, t)})`}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        }
      >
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
          emptyTitle="No students have this conflict"
          emptyDescription="Pick another conflict type above to check it."
        />
      </SectionCard>
    </Box>
  );
}
