import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import { ROLES } from '../utils/constants';
import BachelorProjectPage from '../pages/bachelorProjects/BachelorProjectPage';

const roles = [ROLES.ADVISOR, ROLES.COORDINATOR];

export const routes = [{ path: '/bachelor-projects', element: <BachelorProjectPage />, roles }];
export const navItems = [
  { label: 'Bachelor project', path: '/bachelor-projects', roles, group: 'Students', icon: SchoolOutlinedIcon, hidden: true }, // opened from the student hub
];