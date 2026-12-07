import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import { ROLES } from '../utils/constants';
import AskWovnPage from '../pages/askWovn/AskWovnPage';

// Ask Wovn: the role-aware assistant, open to all five roles. Owner: Abdulrahman Mohamed.
const ALL_ROLES = Object.values(ROLES);

export const routes = [{ path: '/ask-wovn', element: <AskWovnPage />, roles: ALL_ROLES }];
export const navItems = [
  {
    label: 'Ask Wovn',
    path: '/ask-wovn',
    roles: ALL_ROLES,
    group: 'Scheduling',
    icon: AutoAwesomeOutlinedIcon,
  },
];
