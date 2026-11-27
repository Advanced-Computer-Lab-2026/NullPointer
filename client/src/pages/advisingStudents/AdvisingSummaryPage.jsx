import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Stack, TextField, Typography } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { findAdvisingStudent, getAdvisingStudentSummary } from '../../api/advisingStudents';
import {
  DetailsList,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../../ui';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import SummarizeOutlinedIcon from '@mui/icons-material/SummarizeOutlined';

function describeAllowance(allowance) {
  if (!allowance || allowance.hours == null) return 'Not defined for this semester';
  if (allowance.onProbation) {
    return `${allowance.hours} hours (probation: reduced from ${allowance.standardHours}, no increase allowed)`;
  }
  return `${allowance.hours} hours`;
}

// Step 1: type one student ID, like the Advising schedules page. No list of students is shown.
function StudentFinder() {
  const navigate = useNavigate();
  const [studentId, setStudentId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    const code = studentId.trim();
    if (!code) {
      setError('Enter a student ID');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const student = await findAdvisingStudent(code);
      navigate(`/advising-summary/${student.id}`);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageContainer maxWidth="md">
      <PageHeader
        title="Advising summary"
        description="Enter an advising student's ID to see their advising reasons, credit-hour allowance, schedule status and bachelor-project eligibility."
      />
      <SectionCard>
        <form onSubmit={submit} noValidate>
          <Stack spacing={2.5} sx={{ maxWidth: 360 }}>
            <TextField
              label="Student ID"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              error={!!error}
              helperText={error || 'For example: 64-10001'}
              autoFocus
            />
            <Button type="submit" variant="contained" disabled={busy}>
              Find student
            </Button>
          </Stack>
        </form>
      </SectionCard>
    </PageContainer>
  );
}

// Step 2: the summary of one student. `embedded` (UI revamp: the Advising summary tab of the student hub) leaves out
// the page frame and the student block, which the hub already shows.
function SummaryView({ id, embedded = false }) {
  // The result remembers which student it belongs to, so another student's data is never shown by mistake.
  const [data, setData] = useState({ id: null, summary: null, error: '' });

  const load = useCallback(() => {
    getAdvisingStudentSummary(id)
      .then((summary) => setData({ id, summary, error: '' }))
      .catch((err) => setData({ id, summary: null, error: getErrorMessage(err) }));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (data.id !== id)
    return embedded ? (
      <LoadingState variant="sections" sections={['details']} />
    ) : (
      <LoadingState header={{ meta: 1 }} sections={['details', { kind: 'text', rows: 2 }]} />
    );
  if (data.error) return <ErrorState message={data.error} onRetry={load} />;

  const { summary } = data;
  const student = summary.student;
  const reasons = summary.advisingReason ?? [];
  const project = summary.bachelorProject;

  const Frame = embedded ? Stack : PageContainer;
  return (
    <Frame spacing={embedded ? 3 : undefined}>
      {!embedded && (
        <PageHeader
          title={student?.fullName ?? 'Advising summary'}
          description="Advising reasons, credit-hour allowance, schedule status and bachelor-project eligibility."
          meta={<StatusChip status={summary.scheduleStatus} />}
        />
      )}

      {!embedded && (
        <SectionCard icon={PersonOutlinedIcon} title="Student">
          <DetailsList
            items={[
              { label: 'Student ID', value: student?.studentId },
              { label: 'GUC email', value: student?.email },
              { label: 'Major', value: student?.major ?? '—' },
              { label: 'Current semester', value: student?.currentSemester },
            ]}
          />
        </SectionCard>
      )}

      <SectionCard icon={SummarizeOutlinedIcon}
        title="Advising summary"
        description="Calculated by the system from the student's records."
      >
        <Stack spacing={2}>
          <DetailsList
            items={[
              { label: 'Advising reasons', value: reasons.length ? reasons.join(', ') : 'None' },
              {
                label: 'Credit-hour allowance',
                value: describeAllowance(summary.creditHourAllowance),
              },
              { label: 'Schedule status', value: summary.scheduleStatus },
              {
                label: 'Bachelor-project eligibility',
                value: project ? (project.eligible ? 'Eligible' : 'Not eligible') : '—',
              },
            ]}
          />
          {project && !project.eligible && (
            <InlineAlert
              severity="info"
              title="Why this student is not eligible for the bachelor project"
            >
              <Stack spacing={0.5}>
                {project.reasons.map((reason) => (
                  <Typography key={reason} variant="body2">
                    {reason}
                  </Typography>
                ))}
              </Stack>
            </InlineAlert>
          )}
          {project?.eligible && (
            <InlineAlert
              severity="success"
              title="Why this student is eligible for the bachelor project"
            >
              <Stack spacing={0.5}>
                <Typography variant="body2">
                  All English courses, including RPW, are passed.
                </Typography>
                <Typography variant="body2">
                  {project.failedCourses?.length
                    ? `All other courses of semesters 1 to 6 are completed. ${project.failedCourses.length} failed (${project.failedCourses.join(', ')}); up to two failed courses are allowed.`
                    : 'All courses of semesters 1 to 6 are passed.'}
                </Typography>
              </Stack>
            </InlineAlert>
          )}
        </Stack>
      </SectionCard>
    </Frame>
  );
}

// REQ-059: advisors, coordinators and administrators open an advising student's summary.
// `embeddedId` (UI revamp): the Advising summary tab of the student hub shows one student's summary without the frame.
export default function AdvisingSummaryPage({ embeddedId }) {
  const { id } = useParams();
  if (embeddedId) return <SummaryView id={embeddedId} embedded />;
  return id ? <SummaryView id={id} /> : <StudentFinder />;
}
