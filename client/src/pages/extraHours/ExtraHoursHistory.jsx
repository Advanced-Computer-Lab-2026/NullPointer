import dayjs from 'dayjs';
import { Stack } from '@mui/material';
import { DataTable, StatusChip } from '../../ui';

const ROLE_LABELS = {
  advisor: 'Advisor',
  coordinator: 'Coordinator',
  advising_student: 'Student',
};

// Approval starts "awaiting payment choice" at the same moment. The server stores both steps; the table shows them as
// one row ("Approved -> Awaiting payment choice") so one action is not listed twice.
function mergeApproval(history) {
  const rows = [];
  for (const h of history) {
    const prev = rows[rows.length - 1];
    const sameMoment = prev && Math.abs(new Date(h.at) - new Date(prev.at)) < 5000;
    if (h.status === 'awaiting_payment_choice' && prev?.status === 'approved' && sameMoment) {
      prev.next = h.status;
    } else {
      rows.push({ ...h });
    }
  }
  return rows;
}

const columns = [
  {
    key: 'at',
    header: 'Date',
    render: (h) => (h.at ? dayjs(h.at).format('D MMM YYYY HH:mm') : '—'),
  },
  {
    key: 'status',
    header: 'Status',
    render: (h) => (
      <Stack direction="row" useFlexGap spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <StatusChip status={h.status} />
        {h.next && (
          <>
            <span aria-hidden="true">→</span>
            <StatusChip status={h.next} />
          </>
        )}
      </Stack>
    ),
  },
  {
    key: 'by',
    header: 'By',
    render: (h) => (h.by ? `${h.by.fullName}${ROLE_LABELS[h.by.role] ? ` (${ROLE_LABELS[h.by.role]})` : ''}` : '—'),
  },
  { key: 'note', header: 'Note', render: (h) => h.note || '—' },
];

// REQ-095: the status and decision history of one extra-hours request, oldest first.
export default function ExtraHoursHistory({ history = [] }) {
  return (
    <DataTable
      columns={columns}
      rows={mergeApproval(history).map((h, i) => ({ ...h, id: `${h.status}-${i}` }))}
      emptyTitle="No history yet"
      emptyDescription="Each decision and payment step appears here as it happens."
    />
  );
}
