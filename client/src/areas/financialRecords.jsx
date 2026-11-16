import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import { ROLES } from '../utils/constants';
import FinancialRecordsPage from '../pages/financialRecords/FinancialRecordsPage';

// Extra-hours financial records (REQ-098, REQ-099, REQ-100).
const ROLES_ALLOWED = [ROLES.COORDINATOR, ROLES.ADMINISTRATOR];

export const routes = [{ path: '/financial-records', element: <FinancialRecordsPage />, roles: ROLES_ALLOWED }];
export const navItems = [
  {
    label: 'Financial records',
    path: '/financial-records',
    roles: ROLES_ALLOWED,
    group: 'Finance',
    icon: RequestQuoteOutlinedIcon,
  },
];
