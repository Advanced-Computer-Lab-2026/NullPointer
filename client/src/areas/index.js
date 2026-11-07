// Collects every area file in this folder. Each area file (for example swapRequests.jsx) exports:
//   export const routes = [{ path: '/swap-requests', element: <SwapRequestsPage />, roles: [ROLES.NORMAL_STUDENT] }];
//   export const navItems = [{ label: 'Swap requests', path: '/swap-requests', roles: [...], group: 'Scheduling', icon: SwapHorizIcon }];
//   export const homeWidgets = [{ key: 'pending-work', roles: [...], component: PendingWorkWidget }];   // optional
// Nobody edits App.jsx or navItems.js to add a page: add it to your own area file and it appears everywhere.
const modules = import.meta.glob('./*.jsx', { eager: true });
const list = Object.values(modules);

export const areaRoutes = list.flatMap((area) => area.routes ?? []);
export const areaNavItems = list.flatMap((area) => area.navItems ?? []);
export const areaHomeWidgets = list.flatMap((area) => area.homeWidgets ?? []);
