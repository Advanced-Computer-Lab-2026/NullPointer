import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import UiKitPage from '../pages/UiKitPage';

// The component gallery, for the team only. It is shown only when the client runs in development mode AND
// VITE_SHOW_UI_KIT=true is set in client/.env.local. `npm run dev` alone (how the evaluation runs) does not show it,
// and the production build never does.
const enabled = import.meta.env.DEV && import.meta.env.VITE_SHOW_UI_KIT === 'true';

export const routes = enabled ? [{ path: '/ui-kit', element: <UiKitPage /> }] : [];
export const navItems = enabled
  ? [{ label: 'UI kit', path: '/ui-kit', group: 'Account', icon: PaletteOutlinedIcon }]
  : [];
