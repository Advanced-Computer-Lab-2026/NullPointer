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
  WorkflowStepper,
  useNotify,
} from '../ui';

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
      <SectionCard title="Table with filters" description="DataTable, FilterBar and StatusChip">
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
      <SectionCard title="Details and workflow">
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
      <SectionCard title="Messages, dialogs and states">
        <Stack spacing={2}>
          <InlineAlert severity="warning" title="Read-only">
            This schedule was processed and can no longer be edited.
          </InlineAlert>
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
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
