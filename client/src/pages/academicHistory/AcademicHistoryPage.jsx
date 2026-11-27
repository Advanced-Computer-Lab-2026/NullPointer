import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Stack, Tab, Tabs, TextField } from '@mui/material';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import { getAcademicHistory } from '../../api/academicHistory';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES, SITTING_LABELS } from '../../utils/constants';
import HistoryTable from './HistoryTable';
import TranscriptSection from './TranscriptSection';
import MandatoryCandidates from './MandatoryCandidates';
import {
  DetailsList,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
} from '../../ui';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import LibraryBooksOutlinedIcon from '@mui/icons-material/LibraryBooksOutlined';

const REMAINING_STATUS = { failed: 'Failed', unattended: 'Unattended', not_taken: 'Not taken yet' };

const completedColumns = [
  { label: 'Code', render: (c) => c.courseCode },
  { label: 'Course', render: (c) => c.courseName },
  { label: 'Credit hours', render: (c) => c.creditHours },
  { label: 'Grade', render: (c) => c.grade ?? '-' },
  { label: 'Taken in', render: (c) => `${c.season} ${c.academicYear}` },
  { label: 'Sitting', render: (c) => SITTING_LABELS[c.sitting] ?? c.sitting },
];
const currentColumns = [
  { label: 'Code', render: (c) => c.courseCode },
  { label: 'Course', render: (c) => c.courseName },
  { label: 'Credit hours', render: (c) => c.creditHours },
  { label: 'Term', render: (c) => `${c.season} ${c.academicYear}` },
];
const remainingColumns = [
  { label: 'Code', render: (c) => c.code },
  { label: 'Course', render: (c) => c.name },
  { label: 'Credit hours', render: (c) => c.creditHours },
  { label: 'Recommended semester', render: (c) => c.recommendedSemester ?? '-' },
  {
    label: 'Prerequisites',
    render: (c) => (c.prerequisites.length ? c.prerequisites.join(', ') : 'None'),
  },
  { label: 'Offered in', render: (c) => c.offeringSeasons.join(', ') },
  { label: 'Status', render: (c) => REMAINING_STATUS[c.status] ?? c.status },
];

// Staff look a student up by student ID (an advisor can also arrive from the advising students list or the student hub).
function StudentLookup({ initial }) {
  const navigate = useNavigate();
  const [value, setValue] = useState(initial ?? '');
  const submit = (e) => {
    e.preventDefault();
    const id = value.trim();
    if (id) navigate(`/academic-history/${encodeURIComponent(id)}`);
  };
  return (
    <Stack
      component="form"
      onSubmit={submit}
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      sx={{ alignItems: 'flex-start' }}
    >
      <TextField
        label="Student ID"
        placeholder="64-10001"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        helperText="For example 64-10001"
        sx={{ width: { xs: '100%', sm: 320 } }}
      />
      <Button
        type="submit"
        variant="contained"
        disabled={!value.trim()}
        startIcon={<PersonSearchOutlinedIcon />}
        sx={{ mt: { sm: 1 } }}
      >
        View history
      </Button>
    </Stack>
  );
}

// REQ-054 / 055 / 056: an advising student sees their own academic history; advisors and coordinators any advising
// student's. REQ-061: advisors and coordinators also see the mandatory candidates.
// UI revamp: built from the UI kit (page header, titled sections, kit tables, loading, empty and error states).
// `studentRef` + `embedded` show one student's history inside the Academic history tab of the student hub (no page
// frame and no student lookup there).
export default function AcademicHistoryPage({ studentRef, embedded = false }) {
  const { ref: routeRef } = useParams();
  const ref = studentRef ?? routeRef;
  const { user } = useAuth();
  const isStudent = user.role === ROLES.ADVISING_STUDENT;
  const target = isStudent ? 'me' : ref;
  const [tab, setTab] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState({ key: null, history: null, error: '' });
  const requestKey = target ? `${target}|${reloadKey}` : null;

  useEffect(() => {
    if (!requestKey) return undefined;
    let active = true;
    const [who] = requestKey.split('|');
    getAcademicHistory(who)
      .then((history) => active && setState({ key: requestKey, history, error: '' }))
      .catch(
        (e) => active && setState({ key: requestKey, history: null, error: getErrorMessage(e) }),
      );
    return () => {
      active = false;
    };
  }, [requestKey]);

  const isCurrent = Boolean(requestKey) && state.key === requestKey;
  const history = isCurrent ? state.history : null;
  const error = isCurrent ? state.error : '';
  const loading = Boolean(requestKey) && !isCurrent;
  const s = history?.student;

  const content = (
    <>
      {!target && (
        <EmptyState
          icon={PersonSearchOutlinedIcon}
          title="No student selected"
          description="Enter an advising student's ID to view their academic history."
        />
      )}
      {loading && (
        <LoadingState
          variant="sections"
          sections={[{ kind: 'details', columns: 3, rows: 2 }, 'table']}
        />
      )}
      {error && (
        <ErrorState
          title="Could not load the academic history"
          message={error}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      )}

      {history && (
        <>
          <SectionCard icon={BadgeOutlinedIcon} title={isStudent ? 'Your record' : 'Student record'}>
            <DetailsList
              columns={3}
              items={[
                { label: 'Student', value: `${s.fullName} (${s.studentId})` },
                { label: 'Major', value: s.major ?? 'Not declared' },
                { label: 'Current semester', value: s.currentSemester },
                { label: 'GPA', value: s.gpa === null ? '-' : s.gpa.toFixed(2) },
                { label: 'Completed hours', value: s.completedHours },
                {
                  label: 'Advisor',
                  value: s.advisor
                    ? `${s.advisor.fullName} (${s.advisor.email})`
                    : 'Not assigned yet',
                },
              ]}
            />
          </SectionCard>

          <SectionCard icon={LibraryBooksOutlinedIcon} title="Courses" flush>
            <Tabs
              value={tab}
              onChange={(_e, value) => setTab(value)}
              variant="scrollable"
              aria-label="Course lists"
              sx={{
                mb: 1,
                minHeight: 44,
                '& .MuiTab-root': { minHeight: 44, fontWeight: 600, textTransform: 'none' },
              }}
            >
              <Tab label={`Completed (${history.completedCourses.length})`} />
              <Tab label={`Current (${history.currentCourses.length})`} />
              <Tab label={`Remaining (${history.remainingCourses.length})`} />
              {!isStudent && <Tab label="Mandatory candidates" />}
            </Tabs>

            {tab === 0 && (
              <HistoryTable
                label="Completed courses"
                columns={completedColumns}
                rows={history.completedCourses}
                rowKey={(c) => c.courseCode}
                emptyText="No completed courses yet."
              />
            )}
            {tab === 1 && (
              <HistoryTable
                label="Current courses"
                columns={currentColumns}
                rows={history.currentCourses}
                rowKey={(c) => c.courseCode}
                emptyText="No courses in progress."
              />
            )}
            {tab === 2 && (
              <Stack spacing={1.5}>
                {history.remainingNote && (
                  <InlineAlert severity="info">{history.remainingNote}</InlineAlert>
                )}
                <HistoryTable
                  label="Remaining courses"
                  columns={remainingColumns}
                  rows={history.remainingCourses}
                  rowKey={(c) => c.code}
                  emptyText="No remaining courses."
                />
              </Stack>
            )}
            {tab === 3 && !isStudent && (
              <MandatoryCandidates key={`mandatory-${target}`} target={target} />
            )}
          </SectionCard>

          <TranscriptSection
            key={`transcript-${target}`}
            target={target}
            years={history.attendedYears}
          />
        </>
      )}
    </>
  );

  if (embedded) return <Stack spacing={3.5}>{content}</Stack>;

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title={
          isStudent
            ? 'Academic history'
            : s
              ? `${s.fullName}: academic history`
              : 'Academic history'
        }
        description={
          isStudent
            ? 'Your completed, current and remaining courses, and your transcript for each academic year.'
            : "An advising student's completed, current and remaining courses, mandatory candidates and transcripts."
        }
      />
      {!isStudent && (
        <SectionCard icon={PersonSearchOutlinedIcon} title="Find a student">
          <StudentLookup key={ref ?? ''} initial={ref} />
        </SectionCard>
      )}
      {content}
    </PageContainer>
  );
}
