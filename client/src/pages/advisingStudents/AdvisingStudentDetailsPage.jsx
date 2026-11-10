import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Stack, Typography } from '@mui/material';
import dayjs from 'dayjs';
import {
  getAdvisingStudentDetails,
  getAdvisingStudentPreferences,
  getAdvisingStudentSummary,
} from '../../api/advisingStudents';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import RequestExtraHoursDialog from '../extraHours/RequestExtraHoursDialog';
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

// Readable names for the preference types. Keep in sync with PREFERENCE_TYPES in server/src/config/constants.js.
const TYPE_LABELS = {
  preferredDay: 'Preferred day',
  avoidedDay: 'Avoided day',
  desiredDayOff: 'Desired day off',
  preferredTimeRange: 'Preferred time range',
  avoidedTimeRange: 'Avoided time range',
  preferredGroup: 'Preferred group',
};

const formatDate = (value) => dayjs(value).format('D MMM YYYY, HH:mm');

// One preference as a readable sentence, whatever its type
function describeItem(item) {
  const label = TYPE_LABELS[item.type] ?? item.type;
  if (item.startTime && item.endTime) {
    return `${label}: ${item.startTime}–${item.endTime}${item.day ? ` on ${item.day}` : ''}`;
  }
  if (item.groupNumber) {
    const target = [item.courseCode, item.slotType].filter(Boolean).join(' ');
    return `${label}: group ${item.groupNumber}${target ? ` (${target})` : ''}`;
  }
  return `${label}: ${item.day ?? '—'}`;
}

function describeAllowance(allowance) {
  if (!allowance || allowance.hours == null) return 'Not defined for this semester';
  if (allowance.onProbation) {
    return `${allowance.hours} hours (probation: reduced from ${allowance.standardHours}, no increase allowed)`;
  }
  return `${allowance.hours} hours`;
}

function describeBachelorProject(project) {
  if (!project) return '—';
  if (project.eligible) return 'Eligible';
  return project.reasons?.length ? `Not eligible: ${project.reasons.join('; ')}` : 'Not eligible';
}

// REQ-053: an advisor opens an advising student from the list to see their advising details.
// REQ-058: the student's latest submitted scheduling preferences, in priority order.
// REQ-059: advising reasons, credit-hour allowance, schedule status and bachelor-project eligibility.
// REQ-083: the student's assigned advisor can request extra credit hours for them.
export default function AdvisingStudentDetailsPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [extraHoursOpen, setExtraHoursOpen] = useState(false); // REQ-083

  // The result remembers which student it belongs to, so another student's data is never shown by mistake.
  const [data, setData] = useState({ id: null, student: null, summary: null, prefs: null, error: '' });

  const load = useCallback(() => {
    Promise.all([
      getAdvisingStudentDetails(id),
      getAdvisingStudentSummary(id),
      getAdvisingStudentPreferences(id),
    ])
      .then(([student, summary, prefs]) => setData({ id, student, summary, prefs, error: '' }))
      .catch((err) =>
        setData({ id, student: null, summary: null, prefs: null, error: getErrorMessage(err) }),
      );
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (data.id !== id) return <LoadingState />;
  if (data.error) return <ErrorState message={data.error} onRetry={load} />;

  const { student, summary, prefs } = data;
  const reasons = summary.advisingReason ?? [];

  // REQ-083: only the advisor assigned to this student can request extra hours (the server checks it again)
  const myId = user?.id ?? user?._id;
  const advisorId = student.advisor?._id ?? student.advisor?.id;
  const isAssignedAdvisor = Boolean(myId && advisorId && String(advisorId) === String(myId));

  return (
    <PageContainer>
      <PageHeader
        title={student.user?.fullName}
        description="Advising summary, student details and scheduling preferences."
        meta={<StatusChip status={student.workflowStatus} />}
        actions={
          isAssignedAdvisor && (
            <Button variant="contained" onClick={() => setExtraHoursOpen(true)}>
              Request extra hours
            </Button>
          )
        }
      />

      <SectionCard title="Advising summary" description="Calculated by the system from the student's records.">
        <DetailsList
          items={[
            { label: 'Advising reasons', value: reasons.length ? reasons.join(', ') : 'None' },
            { label: 'Credit-hour allowance', value: describeAllowance(summary.creditHourAllowance) },
            { label: 'Schedule status', value: summary.scheduleStatus },
            { label: 'Bachelor-project eligibility', value: describeBachelorProject(summary.bachelorProject) },
          ]}
        />
      </SectionCard>

      <SectionCard title="Student details">
        <DetailsList
          items={[
            { label: 'Student ID', value: student.studentId },
            { label: 'GUC email', value: student.user?.email },
            { label: 'Major', value: student.major ?? '—' },
            { label: 'Current semester', value: student.currentSemester },
            { label: 'GPA', value: student.gpa },
            { label: 'Completed hours', value: student.completedHours },
            { label: 'Academic standing', value: student.academicStanding },
            {
              label: 'Assigned advisor',
              value: student.advisor
                ? `${student.advisor.fullName} (${student.advisor.email})`
                : 'Unassigned',
            },
            { label: 'Blocking step', value: student.blockingStep ?? '—' },
            { label: 'Last update', value: formatDate(student.lastUpdated) },
          ]}
        />
      </SectionCard>

      <SectionCard
        title="Scheduling preferences"
        description="The latest preferences the student submitted, in priority order."
      >
        {!prefs.submitted ? (
          <InlineAlert severity="info">
            This student has not submitted scheduling preferences. They can still receive a schedule.
          </InlineAlert>
        ) : (
          <Stack spacing={1.5}>
            {prefs.term && (
              <Typography variant="body2" color="text.secondary">
                {prefs.term.season} {prefs.term.academicYear}
              </Typography>
            )}
            {prefs.preferences.items.map((item) => (
              <Typography key={item.priority} variant="body2">
                {item.priority}. {describeItem(item)}
              </Typography>
            ))}
            <DetailsList
              items={[
                { label: "Student's note", value: prefs.preferences.note || '—' },
                { label: 'Last updated', value: formatDate(prefs.preferences.lastUpdated) },
              ]}
            />
            <Typography variant="caption" color="text.secondary">
              Preferences are not guaranteed. They cannot override mandatory courses, prerequisites,
              published offerings, capacity, timetable-clash rules, credit-hour limits or approved
              extra-hour rules.
            </Typography>
          </Stack>
        )}
      </SectionCard>

      <RequestExtraHoursDialog
        open={extraHoursOpen}
        studentId={student.studentId}
        onClose={() => setExtraHoursOpen(false)}
        onRequested={() => setExtraHoursOpen(false)}
      />
    </PageContainer>
  );
}