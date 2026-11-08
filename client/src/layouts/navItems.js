import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import AssignmentIndOutlinedIcon from '@mui/icons-material/AssignmentIndOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import EditCalendarOutlinedIcon from '@mui/icons-material/EditCalendarOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import LibraryBooksOutlinedIcon from '@mui/icons-material/LibraryBooksOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import PlaylistAddOutlinedIcon from '@mui/icons-material/PlaylistAddOutlined';
import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import TuneIcon from '@mui/icons-material/Tune';
import ViewListOutlinedIcon from '@mui/icons-material/ViewListOutlined';
import { areaNavItems } from '../areas';
import { ROLES } from '../utils/constants';

// Order of the sidebar sections. A nav item names its section in `group`.
export const NAV_GROUPS = [
  'Scheduling',
  'Students',
  'Catalogue',
  'Finance',
  'Administration',
  'Account',
];

// Sidebar links. { label, path, roles (omit = everyone), group, icon }.
// New pages go in YOUR area file (src/areas/<area>.jsx), not here.
const coreItems = [
  {
    label: 'My schedule',
    path: '/my-schedule',
    roles: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT],
    group: 'Scheduling',
    icon: CalendarMonthOutlinedIcon,
  },
  {
    label: 'Scheduling preferences',
    path: '/preferences',
    roles: [ROLES.ADVISING_STUDENT],
    group: 'Scheduling',
    icon: TuneIcon,
  },
  {
    label: 'Swap Destinations',
    path: '/swap-destinations',
    roles: [ROLES.NORMAL_STUDENT],
    group: 'Scheduling',
    icon: SwapHorizIcon,
  },
  {
    label: 'Student schedules',
    path: '/student-schedules',
    roles: [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR],
    group: 'Scheduling',
    icon: EventNoteOutlinedIcon,
  },
  {
    label: 'Advising schedules',
    path: '/advising-schedules',
    roles: [ROLES.ADVISOR, ROLES.COORDINATOR],
    group: 'Scheduling',
    icon: EditCalendarOutlinedIcon,
  },
  {
    label: 'Schedule Templates',
    path: '/schedule-templates',
    roles: [ROLES.COORDINATOR],
    group: 'Scheduling',
    icon: TodayOutlinedIcon,
  },
  {
    label: 'Assign Students',
    path: '/schedule-assignments',
    roles: [ROLES.COORDINATOR],
    group: 'Scheduling',
    icon: AssignmentIndOutlinedIcon,
  },
  {
    label: 'Students',
    path: '/students',
    roles: [ROLES.COORDINATOR, ROLES.ADMINISTRATOR],
    group: 'Students',
    icon: SchoolOutlinedIcon,
  },
  {
    label: 'Advising Students',
    path: '/advising-students',
    roles: [ROLES.ADVISOR],
    group: 'Students',
    icon: GroupsOutlinedIcon,
  },
  {
    label: 'Academic History',
    path: '/academic-history',
    roles: [ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR],
    group: 'Students',
    icon: HistoryEduOutlinedIcon,
  },
  {
    label: 'Academic terms',
    path: '/terms',
    roles: [ROLES.ADMINISTRATOR],
    group: 'Catalogue',
    icon: CalendarMonthOutlinedIcon,
  },
  {
    label: 'Courses',
    path: '/courses',
    roles: [ROLES.ADMINISTRATOR],
    group: 'Catalogue',
    icon: LibraryBooksOutlinedIcon,
  },
  {
    label: 'Create course offering',
    path: '/offerings',
    roles: [ROLES.ADMINISTRATOR],
    group: 'Catalogue',
    icon: PlaylistAddOutlinedIcon,
  },
  {
    label: 'View course offerings',
    path: '/offerings/view',
    roles: [ROLES.ADMINISTRATOR],
    group: 'Catalogue',
    icon: ViewListOutlinedIcon,
  },
  {
    label: 'My Wallet',
    path: '/wallet',
    roles: [ROLES.ADVISING_STUDENT],
    group: 'Finance',
    icon: AccountBalanceWalletOutlinedIcon,
  },
  {
    label: 'User Accounts',
    path: '/users',
    roles: [ROLES.ADMINISTRATOR],
    group: 'Administration',
    icon: ManageAccountsOutlinedIcon,
  },
  {
    label: 'Advisor Management',
    path: '/advisor-management',
    roles: [ROLES.COORDINATOR],
    group: 'Administration',
    icon: AdminPanelSettingsOutlinedIcon,
  },
  { label: 'Notifications', path: '/notifications', group: 'Account', icon: NotificationsNoneIcon },
  { label: 'My Profile', path: '/profile', group: 'Account', icon: PersonOutlinedIcon },
];

const navItems = [...coreItems, ...areaNavItems];

export default navItems;
