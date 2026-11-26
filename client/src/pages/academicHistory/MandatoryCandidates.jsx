import { useEffect, useState } from 'react';
import { Stack } from '@mui/material';
import { getMandatoryCandidates } from '../../api/academicHistory';
import { getErrorMessage } from '../../api/http';
import { SITTING_LABELS } from '../../utils/constants';
import HistoryTable from './HistoryTable';
import { ErrorState, InlineAlert, LoadingState, StatusChip } from '../../ui';

const REASONS = { failed: 'Failed', unattended: 'Unattended' };

const columns = [
  { label: 'Code', render: (c) => c.courseCode },
  { label: 'Course', render: (c) => c.courseName },
  { label: 'Credit hours', render: (c) => c.creditHours },
  { label: 'Reason', render: (c) => <StatusChip status={REASONS[c.reason] ?? c.reason} /> },
  { label: 'Last attempt', render: (c) => `${c.season} ${c.academicYear}` },
  { label: 'Sitting', render: (c) => SITTING_LABELS[c.sitting] ?? c.sitting },
  { label: 'Grade', render: (c) => c.grade ?? '-' },
];

// REQ-061 (advisor and coordinator): failed and unattended courses are mandatory candidates.
// Mount with key={target} so another student starts clean.
export default function MandatoryCandidates({ target }) {
  const [loaded, setLoaded] = useState({ key: null, courses: null, error: '' });

  useEffect(() => {
    let active = true;
    getMandatoryCandidates(target)
      .then(({ courses }) => active && setLoaded({ key: target, courses, error: '' }))
      .catch((e) => active && setLoaded({ key: target, courses: null, error: getErrorMessage(e) }));
    return () => {
      active = false;
    };
  }, [target]);

  const isCurrent = loaded.key === target;
  if (!isCurrent) return <LoadingState variant="list" rows={4} />;
  if (loaded.error)
    return <ErrorState title="Could not load the mandatory candidates" message={loaded.error} />;

  return (
    <Stack spacing={1.5}>
      <InlineAlert severity="info">
        Courses the student failed or did not attend, and has not yet passed or started again. They
        are the mandatory candidates for the next schedule.
      </InlineAlert>
      <HistoryTable
        label="Mandatory course candidates"
        columns={columns}
        rows={loaded.courses}
        rowKey={(c) => c.courseCode}
        emptyText="This student has no failed or unattended courses."
      />
    </Stack>
  );
}
