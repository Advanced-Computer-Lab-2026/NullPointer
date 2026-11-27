import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import { ROLES } from '../utils/constants';
import MyGraduationPlanPage from '../pages/myGraduationPlan/MyGraduationPlanPage';

// REQ-114: the advising student's view of their accepted graduation plan. Owner: Abdulrahman Mohamed.
const STUDENT = [ROLES.ADVISING_STUDENT];

export const routes = [{ path: '/my-graduation-plan', element: <MyGraduationPlanPage />, roles: STUDENT }];
export const navItems = [
  {
    label: 'My graduation plan',
    path: '/my-graduation-plan',
    roles: STUDENT,
    group: 'Academics',
    icon: SchoolOutlinedIcon,
  },
];
