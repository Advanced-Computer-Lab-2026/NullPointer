import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import { ROLES } from '../utils/constants';
import NewGraduationPlanPage from '../pages/graduationPlans/NewGraduationPlanPage';

// Graduation plans (REQ-103 to 107, 113), advisors. Owner: Zeiad.
export const routes = [
  { path: '/graduation-plans/new', element: <NewGraduationPlanPage />, roles: [ROLES.ADVISOR] },
];
export const navItems = [
  {
    label: 'New graduation plan',
    path: '/graduation-plans/new',
    roles: [ROLES.ADVISOR],
    group: 'Students',
    icon: SchoolOutlinedIcon,
  },
];
