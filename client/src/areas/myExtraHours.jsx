import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import { ROLES } from '../utils/constants';
import PaymentHistoryPage from '../pages/myExtraHours/PaymentHistoryPage';

// Extra hours: student settlement (REQ-090-094, 097), advising students. Owner: Omar Ahmed.
// The approved requests themselves (REQ-088) are Eslam's "My extra-hours requests" page with Decision = Approved.
export const routes = [
  {
    path: '/extra-hours-payments',
    element: <PaymentHistoryPage />,
    roles: [ROLES.ADVISING_STUDENT],
  },
];

export const navItems = [
  {
    label: 'Payment history',
    path: '/extra-hours-payments',
    roles: [ROLES.ADVISING_STUDENT],
    group: 'Finance',
    icon: PaymentsOutlinedIcon,
  },
];
