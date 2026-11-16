import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import { ROLES } from '../utils/constants';
import FinancialRecordsPage from '../pages/financialRecords/FinancialRecordsPage';
import FinancialRecordDetailsPage from '../pages/financialRecords/FinancialRecordDetailsPage';

// Extra-hours financial records (REQ-098 to REQ-101, REQ-127). The details page has no nav item; its breadcrumb is automatic.
const ROLES_ALLOWED = [ROLES.COORDINATOR, ROLES.ADMINISTRATOR];

export const routes = [
  { path: '/financial-records', element: <FinancialRecordsPage />, roles: ROLES_ALLOWED },
  { path: '/financial-records/:id', element: <FinancialRecordDetailsPage />, roles: ROLES_ALLOWED },
];
export const navItems = [
  {
    label: 'Financial records',
    path: '/financial-records',
    roles: ROLES_ALLOWED,
    group: 'Finance',
    icon: RequestQuoteOutlinedIcon,
  },
];
