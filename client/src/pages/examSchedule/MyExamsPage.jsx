import { useMemo, useState } from 'react';
import { Box, Chip, Typography } from '@mui/material';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import dayjs from 'dayjs';
import { getMyExams } from '../../api/examSchedules';
import { DataTable, EmptyState, ErrorState, LoadingState, PageContainer, PageHeader } from '../../ui';
import { TwoLines } from '../../components/StudentCells';
import useLoad from '../dashboard/useLoad';
import CalendarSyncButton from '../../components/calendar/CalendarSyncButton';
import CalendarSyncDialog from '../../components/calendar/CalendarSyncDialog';
import {
  daysUntil,
  formatExamDate,
  formatTimeRange,
  formatWeekday,
  roomNames,
  timetableRows,
  termLabel,
} from './examScheduleOptions';

const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });

// Sprint 3: a student's final exams of the current term, once the Coordinator publishes the timetable. The exams go
// to Google Calendar with the REQ-116 sync (the same connection as My schedule).
export default function MyExamsPage() {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const { data, loading, error, reload } = useLoad(() => getMyExams(), 'my-exams');
  const today = useMemo(() => dayjs(), []);
  const rows = useMemo(() => timetableRows(data?.exams ?? []), [data]);

  if (error) return <ErrorState title="Could not load your exams" message={error} onRetry={reload} />;
  if (loading || !data) return <LoadingState header={{ actions: 1 }} sections={['table']} />;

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
    { key: 'rooms', header: 'Room', render: (row) => roomNames(row.rooms) },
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
        description={data.term ? `Your final exams for ${termLabel(data.term)}.` : 'Your final exams for this term.'}
        actions={
          <CalendarSyncButton
            isFinal={data.published && data.exams.length > 0}
            hint="Available once your exam timetable is published"
            onClick={() => setCalendarOpen(true)}
          />
        }
      />
      {calendarOpen && <CalendarSyncDialog onClose={() => setCalendarOpen(false)} />}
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
          description="You'll get a notification when it is."
        />
      )}
    </PageContainer>
  );
}
