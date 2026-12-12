import { useState } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { getErrorMessage } from '../../api/http';
import {
  listAdvisorMeetings,
  MEETING_STATUS,
  setMeetingOutcome,
} from '../../api/advisorMeetingOutcomes';
import {
  DataTable,
  FilterBar,
  PageContainer,
  PageHeader,
  recordCount,
  SectionCard,
  StatusChip,
  useNotify,
  useUrlListState,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';
import { formatWhen } from '../advisorMeetings/format';
import MeetingNoteDialog from './MeetingNoteDialog';

const STATUS_OPTIONS = [
  { value: MEETING_STATUS.BOOKED, label: 'Booked' },
  { value: MEETING_STATUS.ATTENDED, label: 'Attended' },
  { value: MEETING_STATUS.NO_SHOW, label: 'No-show' },
  { value: MEETING_STATUS.CANCELLED, label: 'Cancelled' },
];
const WHEN_OPTIONS = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
];

// statusTone.js has no colour for these two yet, so each borrows the tone of a known status (green, red) and keeps its
// own label. Remove once "attended" and "no show" are added there.
const OUTCOME_CHIPS = {
  [MEETING_STATUS.ATTENDED]: { status: 'completed', label: 'Attended' },
  [MEETING_STATUS.NO_SHOW]: { status: 'failed', label: 'No-show' },
};

// Advisor office hours, advisor side (recipe: list page): the meetings students booked with this advisor. After a
// meeting has started the advisor marks it attended or no-show, and keeps a short private note on it.
export default function AdvisorMeetingsListPage() {
  const notify = useNotify();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({
    status: '',
    when: '',
  });
  const { status, when } = values;
  const { data, loading, error, reload } = useRemoteData(
    () => listAdvisorMeetings({ status: status || undefined, when: when || undefined, page }),
    `${status}|${when}|${page}`,
  );

  const [marking, setMarking] = useState(null); // { id, status } while the request runs
  const [noteFor, setNoteFor] = useState(null);

  const mark = async (meeting, outcome) => {
    setMarking({ id: meeting.id, status: outcome });
    try {
      await setMeetingOutcome(meeting.id, outcome);
      notify.success(
        outcome === MEETING_STATUS.ATTENDED ? 'Marked as attended.' : 'Marked as no-show.',
      );
      reload();
    } catch (err) {
      notify.error(`Could not mark the meeting. ${getErrorMessage(err)}`);
      reload();
    } finally {
      setMarking(null);
    }
  };

  const outcomeButton = (row, outcome, text) => (
    <Button
      size="small"
      variant="outlined"
      onClick={() => mark(row, outcome)}
      loading={marking?.id === row.id && marking.status === outcome}
      disabled={!row.canMarkOutcome || Boolean(marking)}
    >
      {text}
    </Button>
  );

  const columns = [
    { key: 'startAt', header: 'Date and time', render: (row) => formatWhen(row.startAt) },
    { key: 'student', header: 'Student', render: (row) => row.student.name ?? '-' },
    { key: 'studentId', header: 'GUC ID', render: (row) => row.student.studentId ?? '-' },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusChip {...(OUTCOME_CHIPS[row.status] ?? { status: row.status })} />,
    },
    {
      key: 'note',
      header: 'Note',
      width: 260,
      render: (row) => (
        <Typography variant="body2" color={row.note ? 'text.primary' : 'text.secondary'}>
          {row.note || '-'}
        </Typography>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          {outcomeButton(row, MEETING_STATUS.ATTENDED, 'Attended')}
          {outcomeButton(row, MEETING_STATUS.NO_SHOW, 'No-show')}
          <Button
            size="small"
            onClick={() => setNoteFor(row)}
            disabled={!row.canEditNote || Boolean(marking)}
          >
            Edit note
          </Button>
        </Stack>
      ),
    },
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Meetings"
        description="Meetings your advising students booked with you. Mark each one after it has started."
        count={recordCount({ loading, meta: data?.meta, rows: data?.items, noun: 'meeting' })}
      />
      <SectionCard icon={FactCheckOutlinedIcon} title="Your meetings">
        <Stack spacing={2}>
          <FilterBar
            filters={[
              {
                name: 'status',
                label: 'Status',
                value: status,
                onChange: (value) => setValue('status', value),
                options: STATUS_OPTIONS,
              },
              {
                name: 'when',
                label: 'Upcoming or past',
                value: when,
                onChange: (value) => setValue('when', value),
                options: WHEN_OPTIONS,
              },
            ]}
            onReset={reset}
            showReset={hasFilters}
          />
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            loading={loading}
            error={error}
            onRetry={reload}
            meta={data?.meta ?? null}
            onPageChange={setPage}
            emptyTitle={hasFilters ? 'No meetings match' : 'No meetings yet'}
            emptyDescription={
              hasFilters
                ? 'Try changing the filters.'
                : 'Meetings your students book in your office hours appear here.'
            }
          />
        </Stack>
      </SectionCard>

      {noteFor && (
        <MeetingNoteDialog
          key={noteFor.id}
          meeting={noteFor}
          onClose={() => setNoteFor(null)}
          onSaved={() => {
            setNoteFor(null);
            reload();
          }}
        />
      )}
    </PageContainer>
  );
}
