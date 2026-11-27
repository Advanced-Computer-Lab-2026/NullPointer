import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { Button, Chip, Stack } from '@mui/material';
import EditCalendarOutlinedIcon from '@mui/icons-material/EditCalendarOutlined';
import HistoryIcon from '@mui/icons-material/History';
import StudentHub from '../../components/StudentHub';
import useAuth from '../../hooks/useAuth';
import { draftAction } from '../../utils/studentHub';
import dayjs from 'dayjs';
import { getStudent } from '../../api/students';
import { getErrorMessage } from '../../api/http';
import { ROLES, ROLE_LABELS } from '../../utils/constants';
import { probationStreakText, probationWarningText } from '../../utils/probation';
import {
  DetailsList,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../../ui';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined';

const formatDate = (value) => (value ? dayjs(value).format('YYYY-MM-DD HH:mm') : null);

// REQ-009: a coordinator or administrator opens a student from the Students list to see their details.
// REQ-118: an advising student's details also show the probation counter and the warning email.
// UI revamp (student hub): the header shows where the student stands and the next step; tabs hold the schedule
// (REQ-031), and for advising students the advising summary (REQ-059) and academic history (REQ-054 to 056).
export default function StudentDetailsPage() {
  const { id } = useParams();
  const { user } = useAuth() ?? {};
  // The result remembers which student it belongs to, so a different student's data is never shown by mistake.
  const [result, setResult] = useState({ id: null, student: null, error: '' });

  const load = useCallback(() => {
    let ignore = false;
    getStudent(id)
      .then((student) => {
        if (!ignore) setResult({ id, student, error: '' });
      })
      .catch((e) => {
        if (!ignore) setResult({ id, student: null, error: getErrorMessage(e) });
      });
    return () => {
      ignore = true;
    };
  }, [id]);

  useEffect(() => load(), [load]);

  const retry = () => {
    setResult({ id: null, student: null, error: '' }); // show the loading state again
    load();
  };

  if (result.id === id && result.error)
    return <ErrorState message={result.error} onRetry={retry} />;
  if (result.id !== id || !result.student)
    return (
      <LoadingState
        header={{ meta: 3, actions: 2, tabs: 4 }}
        sections={[
          { kind: 'details', rows: 3 },
          { kind: 'details', rows: 2 },
        ]}
      />
    );

  const student = result.student;
  const advising = student.studentType === ROLES.ADVISING_STUDENT;
  const coordinator = user?.role === ROLES.COORDINATOR;
  const trail = [
    { label: 'Students', to: '/students' },
    { label: student.fullName ?? 'Details', to: `/students/${id}` },
  ];
  // REQ-062: the Coordinator can also create and edit an advising student's draft.
  const draft =
    advising && coordinator ? draftAction(student.workflowStatus, student.studentId) : null;

  const overview = (
    <Stack spacing={3.5}>
      <SectionCard icon={PersonOutlinedIcon} title="Student">
        <DetailsList
          items={[
            { label: 'Student ID', value: student.studentId },
            { label: 'GUC email', value: student.email },
            { label: 'Student type', value: ROLE_LABELS[student.studentType] },
            { label: 'Faculty', value: student.faculty },
            { label: 'Major', value: student.major },
            { label: 'Current semester', value: student.currentSemester },
          ]}
        />
      </SectionCard>

      <SectionCard icon={HistoryEduOutlinedIcon} title="Academic record">
        <DetailsList
          items={[
            { label: 'GPA', value: student.gpa },
            { label: 'Completed hours', value: student.completedHours },
            {
              label: 'Academic standing',
              value: student.academicStanding && <StatusChip status={student.academicStanding} />,
            },
            {
              label: 'Advising reasons',
              value: student.advisingReasons?.length ? student.advisingReasons.join(', ') : null,
            },
          ]}
        />
      </SectionCard>

      {advising && (
        <SectionCard icon={ReportProblemOutlinedIcon}
          title="Probation"
          description="Counted when an administrator records a semester's standings. A warning email goes to the student after a second semester on probation in a row."
        >
          <DetailsList
            items={[
              {
                label: 'Probation semesters in a row',
                value: probationStreakText(student.probationStreak),
              },
              { label: 'Probation warning email', value: probationWarningText(student) },
            ]}
          />
        </SectionCard>
      )}

      <SectionCard icon={EventNoteOutlinedIcon} title="Scheduling">
        <DetailsList
          items={[
            {
              label: 'Assigned advisor',
              value: student.advisor
                ? `${student.advisor.fullName} (${student.advisor.email})`
                : 'Unassigned',
            },
            { label: 'Group number', value: student.groupNumber },
            {
              label: 'Workflow status',
              value: student.workflowStatus && <StatusChip status={student.workflowStatus} />,
            },
            { label: 'Blocking step', value: student.blockingStep },
          ]}
        />
      </SectionCard>

      <SectionCard icon={ManageAccountsOutlinedIcon} title="Account">
        <DetailsList
          items={[
            {
              label: 'Account status',
              value: <StatusChip status={student.isActive ? 'active' : 'inactive'} />,
            },
            { label: 'Created', value: formatDate(student.createdAt) },
            { label: 'Last update', value: formatDate(student.lastUpdated) },
          ]}
        />
      </SectionCard>
    </Stack>
  );

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title={student.fullName}
        description={`${ROLE_LABELS[student.studentType] ?? 'Student'} ${student.studentId} · ${student.major ?? 'No major'} · semester ${student.currentSemester ?? '-'}`}
        meta={
          <>
            {student.workflowStatus && <StatusChip status={student.workflowStatus} />}
            {student.academicStanding && <StatusChip status={student.academicStanding} />}
            <StatusChip status={student.isActive ? 'active' : 'inactive'} />
            {student.blockingStep && (
              <Chip
                size="small"
                color="warning"
                variant="outlined"
                label={`Waiting on: ${student.blockingStep}`}
              />
            )}
          </>
        }
        actions={
          <>
            {draft && (
              <Button
                component={RouterLink}
                to={draft.to}
                state={{ label: draft.crumb, trail }}
                variant="contained"
                startIcon={<EditCalendarOutlinedIcon />}
              >
                {draft.label}
              </Button>
            )}
            {advising && coordinator && (
              // REQ-060: the bachelor project page checks the student's eligibility
              <Button
                component={RouterLink}
                to={`/bachelor-projects?studentId=${encodeURIComponent(student.studentId)}`}
                state={{ label: 'Bachelor project', trail }}
                variant="outlined"
              >
                Bachelor project
              </Button>
            )}
            {/* REQ-123: from an advising student's details, open that student's processing and reopening history */}
            {advising && (
              <Button
                component={RouterLink}
                to={`/schedule-activity?student=${encodeURIComponent(id)}`}
                variant="outlined"
                startIcon={<HistoryIcon />}
              >
                View schedule history
              </Button>
            )}
          </>
        }
      />
      <StudentHub student={{ id, studentId: student.studentId, advising }} overview={overview} />
    </PageContainer>
  );
}
