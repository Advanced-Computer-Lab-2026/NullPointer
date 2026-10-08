import { ROLES } from '../utils/constants';

// Sidebar links. Add one object per page you build, for example:
//   { label: 'Students', path: '/students', roles: [ROLES.COORDINATOR, ROLES.ADVISOR] }
// `roles` = who sees the link (leave it out to show it to everyone). Import ROLES from '../utils/constants'.
// This only hides the link: also guard the route in App.jsx and the endpoint on the server.
const navItems = [
  // REQ-031, REQ-032, REQ-033
  {
    label: 'My schedule',
    path: '/my-schedule',
    roles: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT],
  },
  // REQ-057
  { label: 'Scheduling preferences', path: '/preferences', roles: [ROLES.ADVISING_STUDENT] },
  // REQ-031
  {
    label: 'Student schedules',
    path: '/student-schedules',
    roles: [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR],
  },
  // REQ-062
  {
    label: 'Advising schedules',
    path: '/advising-schedules',
    roles: [ROLES.ADVISOR, ROLES.COORDINATOR],
  },
  { label: 'Create course offering', path: '/offerings', roles: [ROLES.ADMINISTRATOR] },
  { label: 'View course offerings', path: '/offerings/view', roles: [ROLES.ADMINISTRATOR] },
  { label: 'My Profile', path: '/profile' },
  { label: 'Notifications', path: '/notifications' },
  { label: 'Academic terms', path: '/terms', roles: [ROLES.ADMINISTRATOR] },
  { label: 'Advising Students', path: '/advising-students', roles: [ROLES.ADVISOR] },
  { label: 'Schedule Templates', path: '/schedule-templates', roles: [ROLES.COORDINATOR] },
  { label: 'Assign Students', path: '/schedule-assignments', roles: [ROLES.COORDINATOR] },
  { label: 'Courses', path: '/courses', roles: [ROLES.ADMINISTRATOR] },
  { label: 'Swap Destinations', path: '/swap-destinations', roles: [ROLES.NORMAL_STUDENT] },
  { label: 'Academic History', path: '/academic-history', roles: [ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR] },
  { label: 'User Accounts', path: '/users', roles: [ROLES.ADMINISTRATOR] },
  { label: 'Students', path: '/students', roles: [ROLES.COORDINATOR, ROLES.ADMINISTRATOR] },
  { label: 'My Wallet', path: '/wallet', roles: [ROLES.ADVISING_STUDENT] },
];

export default navItems;
