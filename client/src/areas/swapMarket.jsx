import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import { ROLES } from '../utils/constants';
import SwapMarketPage from '../pages/swapMarket/SwapMarketPage';

// Sprint 3, Smart Swap Marketplace. The Coordinator's overview (SM-08); the student pages (SM-01, 02, 04, 07) are
// added here by the feature partner.
const COORDINATOR = [ROLES.COORDINATOR];

export const routes = [
  { path: '/swap-marketplace', element: <SwapMarketPage />, roles: COORDINATOR },
];
export const navItems = [
  {
    label: 'Swap marketplace',
    path: '/swap-marketplace',
    roles: COORDINATOR,
    group: 'Scheduling',
    icon: StorefrontOutlinedIcon,
  },
];
