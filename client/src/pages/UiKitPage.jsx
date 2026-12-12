import { useState } from 'react';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import {
  ConfirmDialog,
  DataTable,
  DetailsList,
  EmptyState,
  ErrorState,
  FilterBar,
  FormDialog,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatusChip,
  Timetable,
  WorkflowStepper,
  BrandLockup,
  useNotify,
} from '../ui';
import { palette } from '../ui/themeVars';
import CalendarViewWeekOutlinedIcon from '@mui/icons-material/CalendarViewWeekOutlined';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';

const DEMO_DAYS = [
  {
    day: 'Saturday',
    sessions: [
      {
        key: 1,
        code: 'CSEN 701',
        detail: 'Lecture 4 · H12',
        type: 'lecture',
        startTime: '08:30',
        endTime: '10:30',
      },
    ],
  },
  { day: 'Sunday', isDayOff: true, sessions: [] },
  {
    day: 'Monday',
    sessions: [
      {
        key: 2,
        code: 'CSEN 701',
        detail: 'Tutorial 4 · C3.110',
        type: 'tutorial',
        startTime: '10:45',
        endTime: '12:45',
        hasClash: true,
      },
      {
        key: 3,
        code: 'DMET 502',
        detail: 'Tutorial 2 · C3.202',
        type: 'tutorial',
        startTime: '10:45',
        endTime: '12:45',
        hasClash: true,
      },
    ],
  },
  {
    day: 'Tuesday',
    sessions: [
      {
        key: 4,
        code: 'CSEN 703',
        detail: 'Lab 1 · C6.201',
        type: 'lab',
        week: 'A',
        startTime: '13:00',
        endTime: '15:00',
      },
    ],
  },
  {
    day: 'Wednesday',
    sessions: [
      {
        key: 5,
        code: 'CSEN 704',
        detail: 'Lecture 1 · H2',
        type: 'lecture',
        startTime: '08:30',
        endTime: '10:30',
      },
    ],
  },
  {
    day: 'Thursday',
    sessions: [
      {
        key: 6,
        code: 'CSEN 702',
        detail: 'Lecture 2 · H10',
        type: 'lecture',
        startTime: '10:45',
        endTime: '12:45',
      },
    ],
  },
];

const ROWS = [
  { id: 1, name: 'Layla Hassan', status: 'Draft' },
  { id: 2, name: 'Omar Adel', status: 'Pending Approval' },
  { id: 3, name: 'Nour Samy', status: 'Processed' },
  { id: 4, name: 'Karim Fathy', status: 'Rejected' },
];
const COLUMNS = [
  { key: 'name', header: 'Student' },
  { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
];

// Development-only gallery (/ui-kit): every kit component once. The visual reference for pages and for AI tools.
export default function UiKitPage() {
  const notify = useNotify();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  return (
    <PageContainer>
      <PageHeader
        title="UI kit"
        description="Every shared component once. Build pages from these; do not restyle them."
        meta={<StatusChip status="Draft" />}
        actions={
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => notify.success('Saved successfully')}
          >
            Primary action
          </Button>
        }
      />
      <SectionCard icon={PaletteOutlinedIcon}
        title="Brand"
        description="The Wovn lockup on ink (sidebar, login) and on paper."
      >
        <Box
          sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' } }}
        >
          <Box sx={{ p: 3, borderRadius: 1, bgcolor: (t) => palette(t).sidebar?.main }}>
            <BrandLockup tone="dark" />
          </Box>
          <Box
            sx={{
              p: 3,
              borderRadius: 1,
              bgcolor: 'background.paper',
              border: 1,
              borderColor: 'divider',
            }}
          >
            <BrandLockup tone="light" />
          </Box>
        </Box>
      </SectionCard>
      <Box
        sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}
      >
        <StatCard
          label="Pending requests"
          value="12"
          hint="3 need your decision"
          tone="warning"
          to="/"
        />
        <StatCard label="Processed schedules" value="148" tone="success" />
        <StatCard label="Open swaps" value="5" tone="info" />
      </Box>
      <SectionCard icon={TableChartOutlinedIcon} title="Table with filters" description="DataTable, FilterBar and StatusChip">
        <Stack spacing={2}>
          <FilterBar
            search={{ value: search, onChange: setSearch, placeholder: 'Search students' }}
            filters={[
              {
                name: 'status',
                label: 'Status',
                value: status,
                onChange: setStatus,
                options: ['Draft', 'Processed'],
              },
            ]}
            showReset={!!(search || status)}
            onReset={() => {
              setSearch('');
              setStatus('');
            }}
          />
          <DataTable columns={COLUMNS} rows={ROWS} />
        </Stack>
      </SectionCard>
      <SectionCard icon={ListAltOutlinedIcon} title="Details and workflow">
        <Stack spacing={3}>
          <DetailsList
            items={[
              { label: 'Student', value: 'Layla Hassan' },
              { label: 'Term', value: 'Winter 2026/2027' },
              { label: 'Notes', value: '' },
            ]}
          />
          <WorkflowStepper steps={['Submitted', 'Under review', 'Decided']} activeStep={1} />
        </Stack>
      </SectionCard>
      <SectionCard icon={CalendarViewWeekOutlinedIcon}
        title="Timetable"
        description="The one weekly grid. WeeklyCalendar and WeeklySchedule both draw through it; never build another."
      >
        <Timetable days={DEMO_DAYS} highlightToday />
      </SectionCard>
      <SectionCard icon={ForumOutlinedIcon} title="Messages, dialogs and states">
        <Stack spacing={2}>
          <InlineAlert severity="warning" title="Read-only">
            This schedule was processed and can no longer be edited.
          </InlineAlert>
          <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            <Button onClick={() => notify.success('Saved successfully')}>Success message</Button>
            <Button onClick={() => notify.error('Could not save. Try again.')}>
              Error message
            </Button>
            <Button color="error" onClick={() => setConfirmOpen(true)}>
              Confirm dialog
            </Button>
            <Button onClick={() => setFormOpen(true)}>Form dialog</Button>
          </Stack>
          <Typography variant="subtitle2">Empty, error and loading</Typography>
          <EmptyState title="No requests yet" description="Requests you submit will appear here." />
          <ErrorState onRetry={() => notify.info('Retrying')} />
          <LoadingState variant="list" rows={2} />
        </Stack>
      </SectionCard>
      <ConfirmDialog
        open={confirmOpen}
        title="Delete this request?"
        description="The request is removed and the student is notified. This cannot be undone."
        confirmLabel="Delete"
        tone="error"
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          notify.success('Request deleted');
        }}
      />
      <FormDialog
        open={formOpen}
        title="Add a note"
        onClose={() => setFormOpen(false)}
        onSubmit={() => {
          setFormOpen(false);
          notify.success('Note saved');
        }}
      >
        <TextField label="Note" multiline minRows={3} />
      </FormDialog>
    </PageContainer>
  );
}
