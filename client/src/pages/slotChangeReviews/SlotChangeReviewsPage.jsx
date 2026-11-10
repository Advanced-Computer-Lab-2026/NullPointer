import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { listSlotChangeReviews } from '../../api/slotChangeReviews';
import { SLOT_TYPE_LABELS } from '../../utils/constants';
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
} from '../../ui';

// Formats a submitted time consistently with the other request pages.
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');

// Shows the student name with their university identifier when the server provides it.
const studentText = (student) => {
  if (!student) return '-';
  return student.studentId ? `${student.fullName} (${student.studentId})` : student.fullName;
};

// Shows the assigned slot succinctly in a table cell.
const slotText = (slot) =>
  slot
    ? `${slot.day} ${slot.startTime}-${slot.endTime}, ${slot.room}${
        slot.groupNumber ? ` (group ${slot.groupNumber})` : ''
      }`
    : '-';

// REQ-043: advisors see their assigned students' slot-change requests; coordinators see every request.
export default function SlotChangeReviewsPage() {
  const { page, setPage } = useUrlListState({});
  const [version, setVersion] = useState(0);
  const [state, setState] = useState({ key: '', items: [], meta: null, error: '' });

  // Loads the current server-authorized page; cleanup prevents stale results replacing the newer page.
  useEffect(() => {
    let active = true;
    const key = `${page}|${version}`;
    listSlotChangeReviews({ page })
      .then(({ items, meta }) => {
        if (active) setState({ key, items: items ?? [], meta, error: '' });
      })
      .catch((error) => {
        if (active) setState({ key, items: [], meta: null, error: getErrorMessage(error) });
      });
    return () => {
      active = false;
    };
  }, [page, version]);

  const loading = state.key !== `${page}|${version}`;
  const columns = [
    { key: 'student', header: 'Student', render: (row) => studentText(row.student) },
    { key: 'courseCode', header: 'Course' },
    {
      key: 'slotType',
      header: 'Component',
      render: (row) => SLOT_TYPE_LABELS[row.slotType] ?? row.slotType,
    },
    { key: 'currentSlot', header: 'Current slot', render: (row) => slotText(row.currentSlot) },
    { key: 'preferenceNote', header: 'Student preference', render: (row) => row.preferenceNote || '-' },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    { key: 'createdAt', header: 'Submitted', render: (row) => formatDate(row.createdAt) },
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Slot-change requests"
        description="Review requests from advising students you are permitted to support."
      />
      <SectionCard
        title="Requests"
        description="Advisors see requests from their assigned students. Coordinators see all requests."
        flush
      >
        <DataTable
          columns={columns}
          rows={loading ? [] : state.items}
          loading={loading}
          error={loading ? '' : state.error}
          onRetry={() => setVersion((current) => current + 1)}
          meta={loading ? null : state.meta}
          onPageChange={setPage}
          emptyTitle="No slot-change requests"
          emptyDescription="Requests from advising students will appear here when they are submitted."
        />
      </SectionCard>
    </PageContainer>
  );
}
