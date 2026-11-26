import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import AssignmentIndOutlinedIcon from '@mui/icons-material/AssignmentIndOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import EditCalendarOutlinedIcon from '@mui/icons-material/EditCalendarOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import LibraryBooksOutlinedIcon from '@mui/icons-material/LibraryBooksOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import PlaylistAddOutlinedIcon from '@mui/icons-material/PlaylistAddOutlined';
import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import TuneIcon from '@mui/icons-material/Tune';
import ViewListOutlinedIcon from '@mui/icons-material/ViewListOutlined';
import { areaNavItems } from '../areas';
import { ROLES } from '../utils/constants';

// Order of the sidebar sections. A nav item names its section in `group`.
export const NAV_GROUPS = ['Scheduling', 'Students', 'Academics', 'Requests', 'Catalogue', 'Finance', 'Administration'];

// Tab groups (UI revamp, PM feedback week): sibling pages that serve one job share ONE sidebar link and show a tab strip
// (PageTabs) at the top. Each tab keeps its own route, so the pages themselves do not change.
// A nav item joins a group with `tabGroup: '<key>'`, names its tab with `tabLabel` and orders it with `tabOrder`.
// The sidebar link opens the first tab the role can see; a group with one visible tab shows no strip.
export const TAB_GROUPS = {
  'swap-requests': { label: 'Swap requests', group: 'Scheduling', icon: SwapHorizIcon },
  requests: { label: 'Requests', group: 'Requests', icon: InboxOutlinedIcon },
  'my-requests': { label: 'My requests', group: 'Requests', icon: InboxOutlinedIcon },
  offerings: { label: 'Course offerings', group: 'Catalogue', icon: ViewListOutlinedIcon },
};

// Sidebar links. { label, path, roles (omit = everyone), group, icon, tabGroup?, tabLabel?, tabOrder?, hidden?, top? }.
// `top: true` places the link right under Home, before the sections (Search by ID).
// `hidden: true` keeps a page out of the sidebar but in the page search (Ctrl K); it is reached from another page
// (the student hub, the home page). Hidden pages get a breadcrumb.
// New pages go in YOUR area file (src/areas/<area>.jsx), not here.
const STAFF_HISTORY = [ROLES.ADVISOR, ROLES.COORDINATOR];

const coreItems = [
  { label: 'My schedule', path: '/my-schedule', roles: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT], group: 'Scheduling', icon: CalendarMonthOutlinedIcon },
  { label: 'Scheduling preferences', path: '/preferences', roles: [ROLES.ADVISING_STUDENT], group: 'Scheduling', icon: TuneIcon },
  // REQ-031 for staff: opened from the Schedule tab of the student hub.
  { label: 'Student schedules', path: '/student-schedules', roles: [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR], group: 'Scheduling', icon: EventNoteOutlinedIcon, hidden: true },
  // REQ-062: opened from the student hub ("Create draft" / "Continue draft") and the advisor home.
  { label: 'Advising schedules', path: '/advising-schedules', roles: [ROLES.ADVISOR, ROLES.COORDINATOR], group: 'Scheduling', icon: EditCalendarOutlinedIcon, hidden: true },
  { label: 'Schedule templates', path: '/schedule-templates', roles: [ROLES.COORDINATOR], group: 'Scheduling', icon: TodayOutlinedIcon },
  { label: 'Assign students', path: '/schedule-assignments', roles: [ROLES.COORDINATOR], group: 'Scheduling', icon: AssignmentIndOutlinedIcon },
  { label: 'Students', path: '/students', roles: [ROLES.COORDINATOR, ROLES.ADMINISTRATOR], group: 'Students', icon: SchoolOutlinedIcon },
  { label: 'Advising students', path: '/advising-students', roles: [ROLES.ADVISOR], group: 'Students', icon: GroupsOutlinedIcon },
  { label: 'Academic history', path: '/academic-history', roles: [ROLES.ADVISING_STUDENT], group: 'Academics', icon: HistoryEduOutlinedIcon },
  // Staff open a student's history from the Academic history tab of the student hub.
  { label: 'Academic history', path: '/academic-history', roles: STAFF_HISTORY, group: 'Students', icon: HistoryEduOutlinedIcon, hidden: true },
  { label: 'Academic terms', path: '/terms', roles: [ROLES.ADMINISTRATOR], group: 'Catalogue', icon: CalendarMonthOutlinedIcon },
  { label: 'Courses', path: '/courses', roles: [ROLES.ADMINISTRATOR], group: 'Catalogue', icon: LibraryBooksOutlinedIcon },
  { label: 'View course offerings', path: '/offerings/view', roles: [ROLES.ADMINISTRATOR], group: 'Catalogue', icon: ViewListOutlinedIcon, tabGroup: 'offerings', tabLabel: 'Offerings', tabOrder: 1 },
  { label: 'Create course offering', path: '/offerings', roles: [ROLES.ADMINISTRATOR], group: 'Catalogue', icon: PlaylistAddOutlinedIcon, tabGroup: 'offerings', tabLabel: 'Create', tabOrder: 2 },
  { label: 'My Wallet', path: '/wallet', roles: [ROLES.ADVISING_STUDENT], group: 'Finance', icon: AccountBalanceWalletOutlinedIcon },
  { label: 'User accounts', path: '/users', roles: [ROLES.ADMINISTRATOR], group: 'Administration', icon: ManageAccountsOutlinedIcon },
  { label: 'Advisor management', path: '/advisor-management', roles: [ROLES.COORDINATOR], group: 'Administration', icon: AdminPanelSettingsOutlinedIcon },
];


const navItems = [...coreItems, ...areaNavItems];

export default navItems;

// The items a role can open (sidebar links, tabs and hidden pages), for the page search.
export const itemsForRole = (role, items = navItems) => items.filter((item) => !item.roles || item.roles.includes(role));

// The items that count as sidebar pages (shown directly, or as a tab of a sidebar link): used for the active link and
// the breadcrumb. Hidden pages are left out, so they get a breadcrumb.
export const sidebarPages = (items) => items.filter((item) => !item.hidden);

// The sidebar entries of one role, in order: plain links, and one link per tab group (opening its first visible tab).
// Each entry: { label, path, icon, group, members: [paths it stands for] }.
export function sidebarEntries(items) {
  const entries = [];
  const seenGroups = new Map();
  for (const item of sidebarPages(items)) {
    if (!item.tabGroup) {
      entries.push({
        label: item.label,
        path: item.path,
        icon: item.icon,
        group: item.group,
        top: Boolean(item.top),
        members: [item.path],
      });
      continue;
    }
    const tabs = groupTabs(item.tabGroup, items);
    if (seenGroups.has(item.tabGroup)) continue;
    const def = TAB_GROUPS[item.tabGroup] ?? { label: item.label, group: item.group };
    const entry = {
      label: def.label,
      path: tabs[0].path,
      icon: def.icon ?? item.icon,
      group: def.group ?? item.group,
      members: tabs.map((tab) => tab.path),
    };
    seenGroups.set(item.tabGroup, entry);
    entries.push(entry);
  }
  return entries;
}

// The visible tabs of a group, ordered: [{ label, path }].
export function groupTabs(key, items) {
  return sidebarPages(items)
    .filter((item) => item.tabGroup === key)
    .sort((a, b) => (a.tabOrder ?? 99) - (b.tabOrder ?? 99))
    .map((item) => ({ label: item.tabLabel ?? item.label, path: item.path }));
}
