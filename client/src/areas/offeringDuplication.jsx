import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DuplicateOfferingsPage from '../pages/offerings/DuplicateOfferingsPage';
import { ROLES } from '../utils/constants';

// REQ-024: administrator-only term-to-term offering duplication.
export const routes = [
  { path: '/offerings/duplicate', element: <DuplicateOfferingsPage />, roles: [ROLES.ADMINISTRATOR] },
];

export const navItems = [
  {
    label: 'Duplicate offerings',
    path: '/offerings/duplicate',
    roles: [ROLES.ADMINISTRATOR],
    group: 'Catalogue',
    icon: ContentCopyOutlinedIcon,
    tabGroup: 'offerings',
    tabLabel: 'Duplicate',
    tabOrder: 3,
  },
];
