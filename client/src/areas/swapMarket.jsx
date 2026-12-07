import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import SwapCallsOutlinedIcon from '@mui/icons-material/SwapCallsOutlined';
import { ROLES } from '../utils/constants';
import SwapMarketPage from '../pages/swapMarket/SwapMarketPage';
import MySwapPage from '../pages/swapMarket/MySwapPage';
import JoinSwapMarketPage from '../pages/swapMarket/JoinSwapMarketPage';
import SwapMatchPage from '../pages/swapMarket/SwapMatchPage';

// Sprint 3, Smart Swap Marketplace. The Coordinator's overview (SM-08, Khalid) and the normal student's pages
// (SM-01, 02, 04, 07): My swap (status and timeline), join or edit, and the match page linked from the emails.
const COORDINATOR = [ROLES.COORDINATOR];
const NORMAL = [ROLES.NORMAL_STUDENT];

export const routes = [
  { path: '/swap-marketplace', element: <SwapMarketPage />, roles: COORDINATOR },
  { path: '/swap-market', element: <MySwapPage />, roles: NORMAL },
  { path: '/swap-market/join', element: <JoinSwapMarketPage />, roles: NORMAL },
  { path: '/swap-market/matches/:id', element: <SwapMatchPage />, roles: NORMAL },
];
export const navItems = [
  {
    label: 'Swap marketplace',
    path: '/swap-marketplace',
    roles: COORDINATOR,
    group: 'Scheduling',
    icon: StorefrontOutlinedIcon,
  },
  {
    label: 'My swap',
    path: '/swap-market',
    roles: NORMAL,
    group: 'Scheduling',
    icon: SwapCallsOutlinedIcon,
  },
];
