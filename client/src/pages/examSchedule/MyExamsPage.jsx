import { useMemo } from 'react';
import { Box, Chip, Typography } from '@mui/material';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import dayjs from 'dayjs';
import { getMyExams } from '../../api/examSchedules';
import { DataTable, EmptyState, ErrorState, LoadingState, PageContainer, PageHeader } from '../../ui';
import { TwoLines } from '../../components/StudentCells';
import useLoad from '../dashboard/useLoad';
import {
  daysUntil,
  formatExamDate,
  formatTimeRange,
  formatWeekday,
  timetableRows,
  termLabel,
} from './examScheduleOptions';

const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });

// Sprint 3: a student's final exams of the current term, once the Coordinator publishes the timetable.
export default function MyExamsPage() {
  const { data, loading, error, reload } = useLoad(() => getMyExams(), 'my-exams');
  const today = useMemo(() => dayjs(), []);
  const rows = useMemo(() => timetableRows(data?.exams ?? []), [data]);

  if (error) return <ErrorState title="Could not load your exams" message={error} onRetry={reload} />;
  if (loading || !data) return <LoadingState header={{ meta: 1 }} sections={['table']} />;

  const columns = [
    {
      key: 'date',
      header: 'Date',
      render: (row) => <TwoLines main={formatExamDate(row.date)} sub={formatWeekday(row.date)} />,
    },
    {
      key: 'time',
      header: 'Time',
      render: (row) => (
        <Box component="span" sx={[mono, { whiteSpace: 'nowrap' }]}>
          {formatTimeRange(row.startTime, row.endTime)}
        </Box>
      ),
    },
    { key: 'course', header: 'Course', render: (row) => <TwoLines main={row.courseCode} sub={row.courseName} /> },
    {
      key: 'when',
      header: 'When',
      align: 'right',
      render: (row) => {
        const label = daysUntil(row.date, today);
        return label === 'Today' || label === 'Tomorrow' ? (
          <Chip size="small" color={label === 'Today' ? 'secondary' : 'default'} label={label} />
        ) : (
          <Typography variant="body2" color="text.secondary" component="span">
            {label}
          </Typography>
        );
      },
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="My exams"
        description="Your final exam dates for this term."
        meta={data.term ? <Chip size="small" variant="outlined" label={termLabel(data.term)} /> : undefined}
      />
      {/* One section only, so no section heading (UI revamp). */}
      {data.published && data.counted === false ? (
        // Published, but the student's own schedule is not counted yet (an advising draft, or no final schedule).
        <EmptyState
          icon={EventNoteOutlinedIcon}
          title="Your schedule isn't final yet"
          description="Your exams will show here once your schedule for this term is final."
        />
      ) : data.published ? (
        <DataTable
          columns={columns}
          rows={rows}
          getRowId={(row) => `${row.courseCode}-${row.date}-${row.startTime}`}
          emptyTitle="You have no exams this term"
          emptyDescription="None of your courses has a final exam in the published timetable."
        />
      ) : (
        <EmptyState
          icon={EventNoteOutlinedIcon}
          title="Your exam timetable isn't published yet"
          description="Check back after the Coordinator publishes it."
        />
      )}
    </PageContainer>
  );
}
