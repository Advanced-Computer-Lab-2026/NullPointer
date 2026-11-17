import { useCallback, useEffect, useState } from 'react';
import { getMyProfile } from '../../api/profile';
import { getErrorMessage } from '../../api/http';
import { ROLE_LABELS } from '../../utils/constants';
import {
  DetailsList,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../../ui';

const STUDENT_TYPE_LABELS = { advising: 'Advising student', normal: 'Normal student' };

function advisorText(advisor) {
  if (!advisor) return 'Not assigned yet';
  return `${advisor.fullName} (${advisor.email})`;
}

// REQ-004: every user sees only their own profile (the server uses the login token, not an id).
// Built on the details recipe (docs/UI_GUIDE.md 4.2): loading skeleton, error with retry, header + sections.
export default function ProfilePage() {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      getMyProfile()
        .then(setProfile)
        .catch((err) => setError(getErrorMessage(err))),
    [],
  );

  useEffect(() => {
    load();
  }, [load]);

  const retry = () => {
    setError('');
    setProfile(null);
    load();
  };

  if (error) {
    return (
      <PageContainer maxWidth="md">
        <ErrorState title="Could not load your profile" message={error} onRetry={retry} />
      </PageContainer>
    );
  }
  if (!profile) return <LoadingState />;

  const student = profile.student;
  const roleLabel = ROLE_LABELS[profile.role] ?? profile.role;

  const accountItems = [
    { label: 'Full name', value: profile.fullName },
    { label: 'GUC email', value: profile.email },
    { label: 'Role', value: roleLabel },
  ];

  const studentItems = student
    ? [
        { label: 'Student ID', value: student.studentId },
        { label: 'Student type', value: STUDENT_TYPE_LABELS[student.studentType] ?? student.studentType },
        { label: 'Major', value: student.major },
        { label: 'Current semester', value: student.currentSemester },
        {
          label: 'Academic standing',
          value: student.academicStanding && <StatusChip status={student.academicStanding} />,
        },
        ...(student.studentType === 'advising'
          ? [{ label: 'Assigned advisor', value: advisorText(student.advisor) }]
          : []),
        {
          label: 'Schedule status',
          value: student.scheduleStatus && <StatusChip status={student.scheduleStatus} />,
        },
      ]
    : [];

  return (
    <PageContainer maxWidth="md">
      <PageHeader
        title="My profile"
        description="The account you are logged in with and, for students, your study record."
        meta={<StatusChip status={roleLabel} />}
      />
      <SectionCard title="Account" description="Who you are logged in as.">
        <DetailsList items={accountItems} />
      </SectionCard>
      {student && (
        <SectionCard title="Student record" description="Your study details and where your schedule stands.">
          <DetailsList items={studentItems} />
        </SectionCard>
      )}
    </PageContainer>
  );
}
