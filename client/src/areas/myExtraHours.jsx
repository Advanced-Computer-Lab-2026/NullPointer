import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import { ROLES } from '../utils/constants';
import ApprovedExtraHoursPage from '../pages/myExtraHours/ApprovedExtraHoursPage';
import SettlementPage from '../pages/myExtraHours/SettlementPage';
import PaymentHistoryPage from '../pages/myExtraHours/PaymentHistoryPage';
import ReceiptPage from '../pages/myExtraHours/ReceiptPage';

// Extra hours: student settlement (REQ-090-094, 097), advising students. Owner: Omar Ahmed.
// The approved requests themselves (REQ-088) are Eslam's "My extra-hours requests" page with Decision = Approved.
const STUDENT = [ROLES.ADVISING_STUDENT];

export const routes = [
  { path: '/extra-hours-settlement', element: <ApprovedExtraHoursPage />, roles: STUDENT }, // REQ-090
  { path: '/extra-hours-settlement/:id', element: <SettlementPage />, roles: STUDENT }, // REQ-090, 092
  { path: '/extra-hours-payments', element: <PaymentHistoryPage />, roles: STUDENT }, // REQ-097
  { path: '/extra-hours-payments/:recordId', element: <ReceiptPage />, roles: STUDENT }, // REQ-094
];

export const navItems = [
  {
    label: 'Settle extra hours',
    path: '/extra-hours-settlement',
    roles: STUDENT,
    group: 'Finance',
    icon: RequestQuoteOutlinedIcon,
  },
  {
    label: 'Payment history',
    path: '/extra-hours-payments',
    roles: STUDENT,
    group: 'Finance',
    icon: PaymentsOutlinedIcon,
  },
];
