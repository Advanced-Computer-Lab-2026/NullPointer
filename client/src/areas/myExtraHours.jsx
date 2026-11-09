import MoreTimeOutlinedIcon from '@mui/icons-material/MoreTimeOutlined';
import { ROLES } from '../utils/constants';
import MyExtraHoursPage from '../pages/myExtraHours/MyExtraHoursPage';
import MyExtraHoursDetailsPage from '../pages/myExtraHours/MyExtraHoursDetailsPage';
import PaymentHistoryPage from '../pages/myExtraHours/PaymentHistoryPage';

// Extra hours: student settlement (REQ-088, 090-094, 097), advising students. Owner: Omar Ahmed.
export const routes = [
  { path: '/my-extra-hours', element: <MyExtraHoursPage />, roles: [ROLES.ADVISING_STUDENT] },
  {
    path: '/my-extra-hours/history',
    element: <PaymentHistoryPage />,
    roles: [ROLES.ADVISING_STUDENT],
  },
  {
    path: '/my-extra-hours/:id',
    element: <MyExtraHoursDetailsPage />,
    roles: [ROLES.ADVISING_STUDENT],
  },
];

export const navItems = [
  {
    label: 'Extra hours',
    path: '/my-extra-hours',
    roles: [ROLES.ADVISING_STUDENT],
    group: 'Finance',
    icon: MoreTimeOutlinedIcon,
  },
];
