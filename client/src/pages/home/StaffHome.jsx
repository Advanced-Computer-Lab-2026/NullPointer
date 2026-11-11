import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { Box, Stack } from '@mui/material';
import EditCalendarOutlinedIcon from '@mui/icons-material/EditCalendarOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import HourglassEmptyOutlinedIcon from '@mui/icons-material/HourglassEmptyOutlined';
import LibraryBooksOutlinedIcon from '@mui/icons-material/LibraryBooksOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import PersonOffOutlinedIcon from '@mui/icons-material/PersonOffOutlined';
import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import { getAdvisingStudents } from '../../api/advisingStudents';
import { getCourses } from '../../api/courses';
import { getUnreadCount } from '../../api/notifications';
import { getStudents } from '../../api/students';
import { getTerms } from '../../api/terms';
import { getUsers } from '../../api/users';
import { DataTable, SectionCard, StatusChip } from '../../ui';
import { ROLES } from '../../utils/constants';
import { LatestNotifications, TileRow } from './HomeParts';
import useHomeData from './useHomeData';

const total = (promise) => promise.then((res) => res.meta?.total ?? 0);
const loadUnread = () => getUnreadCount();
const date = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : '-');
const tile = (state, rest) => ({ ...rest, loading: state.loading, failed: !!state.error });

// Advisor: who is waiting on you, and the counts of your advising students by where they are.
const loadAdvising = () => getAdvisingStudents();
export function AdvisorHome() {
  const navigate = useNavigate();
  const students = useHomeData(loadAdvising);
  const unread = useHomeData(loadUnread);
  const list = students.data ?? [];
  const waiting = list.filter((s) => (s.blockingStep ?? '').startsWith('Advisor'));
  const count = (status) => list.filter((s) => s.workflowStatus === status).length;
  return (
    <>
      <TileRow
        tiles={[
          tile(students, { label: 'Advising students', value: list.length, hint: 'Assigned to advising', icon: GroupsOutlinedIcon, tone: 'info', to: '/advising-students' }),
          tile(students, { label: 'Waiting on you', value: waiting.length, hint: 'Draft to create, finish or process', icon: HourglassEmptyOutlinedIcon, tone: 'warning', to: '/advising-schedules' }),
          tile(students, { label: 'Drafts in progress', value: count('Draft'), hint: `${count('Not Started')} not started yet`, icon: EditCalendarOutlinedIcon, tone: 'secondary', to: '/advising-schedules' }),
          tile(unread, { label: 'Notifications', value: `${unread.data ?? 0} unread`, hint: 'Requests and decisions', icon: NotificationsNoneIcon, tone: 'primary', to: '/notifications' }),
        ]}
      />
      <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.6fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
        <SectionCard title="Waiting on you" description="Advising students whose next step is yours." flush>
          <DataTable
            dense
            columns={[
              { key: 'name', header: 'Student', render: (s) => s.user?.fullName ?? '-' },
              { key: 'studentId', header: 'ID' },
              { key: 'status', header: 'Status', render: (s) => <StatusChip status={s.workflowStatus} /> },
              { key: 'step', header: 'Next step', render: (s) => s.blockingStep },
            ]}
            rows={waiting.slice(0, 6)}
            loading={students.loading}
            error={students.error ? 'Your advising students could not be loaded.' : undefined}
            onRowClick={(s) => navigate(`/advising-students/${s._id}`)}
            emptyTitle="Nothing is waiting on you"
            emptyDescription="New drafts to create or process appear here."
          />
        </SectionCard>
        <LatestNotifications />
      </Box>
    </>
  );
}

// Coordinator: the size of the cohort and the advising students who have not started.
const loadAll = () => total(getStudents({ limit: 1 }));
const loadAdvisingTotal = () => total(getStudents({ limit: 1, studentType: ROLES.ADVISING_STUDENT }));
const loadNotStarted = () => getStudents({ limit: 6, studentType: ROLES.ADVISING_STUDENT, workflowStatus: 'Not Started' });
const loadNormal = () => total(getStudents({ limit: 1, studentType: ROLES.NORMAL_STUDENT }));
export function CoordinatorHome() {
  const navigate = useNavigate();
  const all = useHomeData(loadAll);
  const advising = useHomeData(loadAdvisingTotal);
  const normal = useHomeData(loadNormal);
  const notStarted = useHomeData(loadNotStarted);
  return (
    <>
      <TileRow
        tiles={[
          tile(all, { label: 'Students', value: all.data ?? 0, hint: 'Normal and advising', icon: SchoolOutlinedIcon, tone: 'info', to: '/students' }),
          tile(normal, { label: 'Normal students', value: normal.data ?? 0, hint: 'Assigned to groups', icon: GroupsOutlinedIcon, tone: 'primary', to: '/schedule-assignments' }),
          tile(advising, { label: 'Advising students', value: advising.data ?? 0, hint: 'Built by advisors', icon: EditCalendarOutlinedIcon, tone: 'secondary', to: '/advising-schedules' }),
          tile(notStarted, { label: 'Advising not started', value: notStarted.data?.meta?.total ?? 0, hint: 'No draft yet', icon: HourglassEmptyOutlinedIcon, tone: 'warning', to: '/students?studentType=advising_student&workflowStatus=Not%20Started' }),
        ]}
      />
      <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.6fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
        <SectionCard title="Advising not started" description="Advising students who still have no draft schedule." flush>
          <DataTable
            dense
            columns={[
              { key: 'fullName', header: 'Student' },
              { key: 'studentId', header: 'ID' },
              { key: 'advisor', header: 'Advisor', render: (s) => s.advisor?.fullName ?? s.advisor ?? 'Not assigned' },
              { key: 'status', header: 'Status', render: (s) => <StatusChip status={s.workflowStatus ?? 'Not Started'} /> },
            ]}
            rows={notStarted.data?.items ?? []}
            loading={notStarted.loading}
            error={notStarted.error ? 'The students could not be loaded.' : undefined}
            onRowClick={(s) => navigate(`/students/${s._id ?? s.id}`)}
            emptyTitle="Every advising student has a draft"
            emptyDescription="Students without a draft appear here."
          />
        </SectionCard>
        <LatestNotifications />
      </Box>
    </>
  );
}

// Administrator: the catalogue and accounts at a glance, and the terms with their deadlines.
const loadCourses = () => getCourses({ page: 1, limit: 1 }).then((res) => res.meta?.total ?? 0);
const loadUsers = () => total(getUsers({ page: 1, limit: 1 }));
const loadInactive = () => total(getUsers({ page: 1, limit: 1, status: 'inactive' }));
const loadTerms = () => getTerms();
export function AdminHome() {
  const navigate = useNavigate();
  const students = useHomeData(loadAll);
  const courses = useHomeData(loadCourses);
  const users = useHomeData(loadUsers);
  const inactive = useHomeData(loadInactive);
  const terms = useHomeData(loadTerms);
  return (
    <>
      <TileRow
        tiles={[
          tile(students, { label: 'Students', value: students.data ?? 0, hint: 'Normal and advising', icon: SchoolOutlinedIcon, tone: 'info', to: '/students' }),
          tile(courses, { label: 'Courses', value: courses.data ?? 0, hint: 'In the catalogue', icon: LibraryBooksOutlinedIcon, tone: 'primary', to: '/courses' }),
          tile(users, { label: 'User accounts', value: users.data ?? 0, hint: 'All five roles', icon: ManageAccountsOutlinedIcon, tone: 'secondary', to: '/users' }),
          tile(inactive, { label: 'Deactivated accounts', value: inactive.data ?? 0, hint: 'Cannot sign in', icon: PersonOffOutlinedIcon, tone: 'error', to: '/users?status=inactive' }),
        ]}
      />
      <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.6fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
        <SectionCard title="Academic terms" description="Each term's teaching dates and deadlines." flush>
          <DataTable
            dense
            columns={[
              { key: 'term', header: 'Term', render: (t) => `${t.season} ${t.academicYear}` },
              { key: 'teaching', header: 'Teaching', render: (t) => `${dayjs(t.teachingStart).format('D MMM')} – ${dayjs(t.teachingEnd).format('D MMM YYYY')}` },
              { key: 'advising', header: 'Advising closes', render: (t) => date(t.advisingDeadline) },
              { key: 'swap', header: 'Swaps close', render: (t) => date(t.swapDeadline) },
            ]}
            rows={(terms.data ?? []).slice(0, 4)}
            loading={terms.loading}
            error={terms.error ? 'The terms could not be loaded.' : undefined}
            onRowClick={() => navigate('/terms')}
            emptyTitle="No terms yet"
            emptyDescription="Create the first academic term to start scheduling."
          />
        </SectionCard>
        <Stack spacing={4}>
          <LatestNotifications />
        </Stack>
      </Box>
    </>
  );
}
