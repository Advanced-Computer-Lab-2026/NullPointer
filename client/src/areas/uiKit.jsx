import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import UiKitPage from '../pages/UiKitPage';

// Development-only: the component gallery. Not shown in the production build.
export const routes = import.meta.env.DEV ? [{ path: '/ui-kit', element: <UiKitPage /> }] : [];
export const navItems = import.meta.env.DEV
  ? [{ label: 'UI kit', path: '/ui-kit', group: 'Account', icon: PaletteOutlinedIcon }]
  : [];
