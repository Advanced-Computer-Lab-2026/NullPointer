import AssignmentIndOutlinedIcon from '@mui/icons-material/AssignmentIndOutlined';
import { ROLES } from '../utils/constants';
import AdvisingSummaryPage from '../pages/advisingStudents/AdvisingSummaryPage';

const roles = [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR];

export const routes = [
  { path: '/advising-summary', element: <AdvisingSummaryPage />, roles },
  { path: '/advising-summary/:id', element: <AdvisingSummaryPage />, roles },
];

export const navItems = [
  {
    label: 'Advising summary',
    path: '/advising-summary',
    roles,
    group: 'Students',
    icon: AssignmentIndOutlinedIcon,
    hidden: true, // opened from the Advising summary tab of the student hub
  },
];