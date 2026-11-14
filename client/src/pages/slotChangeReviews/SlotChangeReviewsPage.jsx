import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { Stack, TextField } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { getErrorMessage } from '../../api/http';
import { getAdvisorDropdownData } from '../../api/advisor';
import { listSlotChangeReviewCourses, listSlotChangeReviews } from '../../api/slotChangeReviews';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { SLOT_TYPE_LABELS } from '../../utils/constants';
import {
  DataTable,
  FilterBar,
  InlineAlert,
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

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'withdrawn', label: 'Withdrawn' },
];

const EMPTY_FILTERS = { q: '', status: '', advisorId: '', courseCode: '', submittedFrom: '', submittedTo: '' };

// Uses the field-level validation detail when the server provides one.
const listErrorMessage = (error) => error.response?.data?.details?.[0]?.message ?? getErrorMessage(error);

// REQ-043: advisors see their assigned students' slot-change requests; coordinators see every request.
export default function SlotChangeReviewsPage() {
  const navigate = useNavigate();
  const { user } = useAuth() ?? {};
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);
  const [version, setVersion] = useState(0);
  const [state, setState] = useState({ key: '', items: [], meta: null, error: '' });
  const [advisorOptions, setAdvisorOptions] = useState([]);
  const [courseOptions, setCourseOptions] = useState([]);
  const coordinator = user?.role === ROLES.COORDINATOR;
  const invalidRange = Boolean(
    values.submittedFrom && values.submittedTo && values.submittedTo < values.submittedFrom,
  );

  // Loads Coordinator-visible Advisors for the optional Advisor filter.
  useEffect(() => {
    if (!coordinator) return undefined;
    let active = true;
    getAdvisorDropdownData()
      .then((data) => {
        if (!active) return;
        setAdvisorOptions(
          (data?.advisors ?? [])
            .map((advisor) => ({ value: String(advisor._id), label: advisor.fullName }))
            .sort((left, right) => left.label.localeCompare(right.label)),
        );
      })
      .catch(() => {
        if (active) setAdvisorOptions([]);
      });
    return () => {
      active = false;
    };
  }, [coordinator]);

  // Loads course codes that the current staff member may use to filter this list.
  useEffect(() => {
    let active = true;
    listSlotChangeReviewCourses()
      .then((courses) => {
        if (active) setCourseOptions(courses.map((course) => ({ value: course, label: course })));
      })
      .catch(() => {
        if (active) setCourseOptions([]);
      });
    return () => {
      active = false;
    };
  }, []);

  // Loads the current server-authorized page; cleanup prevents stale results replacing the newer page.
  useEffect(() => {
    if (invalidRange) return undefined;
    let active = true;
    const key = `${values.q}|${values.status}|${values.advisorId}|${values.courseCode}|${values.submittedFrom}|${values.submittedTo}|${page}|${version}`;
    listSlotChangeReviews({ ...values, page })
      .then(({ items, meta }) => {
        if (active) setState({ key, items: items ?? [], meta, error: '' });
      })
      .catch((error) => {
        if (active) setState({ key, items: [], meta: null, error: listErrorMessage(error) });
      });
    return () => {
      active = false;
    };
  }, [invalidRange, page, values, version]);

  const loading =
    !invalidRange &&
    state.key !==
    `${values.q}|${values.status}|${values.advisorId}|${values.courseCode}|${values.submittedFrom}|${values.submittedTo}|${page}|${version}`;
  const columns = [
    { key: 'student', header: 'Student', render: (row) => studentText(row.student) },
    { key: 'advisor', header: 'Advisor', render: (row) => row.advisor?.fullName || 'Unassigned' },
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
        <Stack spacing={2}>
          <FilterBar
            search={{
              value: values.q,
              onChange: (value) => setValue('q', value),
              placeholder: 'Search by student ID, student name or course code',
            }}
            filters={[
              {
                name: 'status',
                label: 'Request status',
                value: values.status,
                onChange: (value) => setValue('status', value),
                options: STATUS_OPTIONS,
              },
              {
                name: 'courseCode',
                label: 'Course',
                value: values.courseCode,
                onChange: (value) => setValue('courseCode', value),
                options: courseOptions,
              },
              ...(coordinator
                ? [
                    {
                      name: 'advisorId',
                      label: 'Advisor',
                      value: values.advisorId,
                      onChange: (value) => setValue('advisorId', value),
                      options: advisorOptions,
                    },
                  ]
                : []),
            ]}
            showReset={hasFilters}
            onReset={reset}
          />
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
            <TextField
              label="Submitted from"
              type="date"
              value={values.submittedFrom}
              onChange={(event) => setValue('submittedFrom', event.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: values.submittedTo || undefined } }}
              sx={{ minWidth: 170 }}
            />
            <TextField
              label="Submitted to"
              type="date"
              value={values.submittedTo}
              onChange={(event) => setValue('submittedTo', event.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: values.submittedFrom || undefined } }}
              sx={{ minWidth: 170 }}
            />
          </Stack>
          {invalidRange && (
            <InlineAlert severity="warning">
              The end date is before the start date. Change one of them to see the requests.
            </InlineAlert>
          )}
          <DataTable
            columns={columns}
            rows={loading || invalidRange ? [] : state.items}
            loading={loading}
            error={loading || invalidRange ? '' : state.error}
            onRetry={() => setVersion((current) => current + 1)}
            meta={loading || invalidRange ? null : state.meta}
            onPageChange={setPage}
            onRowClick={(row) => navigate(`/slot-change-reviews/${row._id}`)}
            emptyTitle={hasFilters ? 'No requests match these filters' : 'No slot-change requests'}
            emptyDescription={
              hasFilters
                ? 'Change the filters or clear them to see every request.'
                : 'Try another search, or wait for an advising student to submit a request.'
            }
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
