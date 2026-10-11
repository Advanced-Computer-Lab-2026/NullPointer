import { ROLES } from '../utils/constants';

const navItems = [
  { label: 'My Profile', path: '/profile' },
  { label: 'Notifications', path: '/notifications' },
  { label: 'Academic terms', path: '/terms', roles: [ROLES.ADMINISTRATOR] },
  { label: 'Courses', path: '/courses', roles: [ROLES.ADMINISTRATOR] },
  { label: 'Create course offering', path: '/offerings', roles: [ROLES.ADMINISTRATOR] },
  { label: 'View course offerings', path: '/offerings/view', roles: [ROLES.ADMINISTRATOR] },
  { label: 'Advisor Management', path: '/advisor-management', roles: [ROLES.COORDINATOR] },
  { label: 'Students', path: '/students', roles: [ROLES.COORDINATOR, ROLES.ADMINISTRATOR] },
  { label: 'Schedule Templates', path: '/schedule-templates', roles: [ROLES.COORDINATOR] },
  { label: 'Assign Students', path: '/schedule-assignments', roles: [ROLES.COORDINATOR] },
  { label: 'My schedule',path: '/my-schedule', roles: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT], },
  { label: 'Scheduling preferences', path: '/preferences', roles: [ROLES.ADVISING_STUDENT] },
  { label: 'Student schedules', path: '/student-schedules', roles: [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR], },
  { label: 'User Accounts', path: '/users', roles: [ROLES.ADMINISTRATOR] },
  { label: 'Advising Students', path: '/advising-students', roles: [ROLES.ADVISOR] },
  { label: 'Advising schedules', path: '/advising-schedules', roles: [ROLES.ADVISOR, ROLES.COORDINATOR], },
  { label: 'Swap Destinations', path: '/swap-destinations', roles: [ROLES.NORMAL_STUDENT] },
  { label: 'Academic History', path: '/academic-history', roles: [ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR] },
  { label: 'My Wallet', path: '/wallet', roles: [ROLES.ADVISING_STUDENT] },
];

export default navItems;