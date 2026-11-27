import ManageSearchOutlinedIcon from '@mui/icons-material/ManageSearchOutlined';
import { ROLES } from '../utils/constants';
import SearchByIdPage from '../pages/searchById/SearchByIdPage';

// Search by ID (UI revamp): one page with a tab per lookup that starts from a student ID. `top: true` places the
// sidebar link right under Home, outside the sidebar sections.
const roles = [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR];

export const routes = [{ path: '/search-by-id', element: <SearchByIdPage />, roles }];

export const navItems = [
  {
    label: 'Search by ID',
    path: '/search-by-id',
    roles,
    icon: ManageSearchOutlinedIcon,
    top: true,
  },
];
