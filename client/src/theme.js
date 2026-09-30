import { createTheme } from '@mui/material';

// One shared theme keeps every page looking the same (UI/UX is graded in Sprint 2).
// Change colours and fonts HERE instead of styling each page separately.
export default createTheme({
  palette: {
    primary: { main: '#1a4f8b' },
    secondary: { main: '#c8553d' },
    background: { default: '#f5f6f8' },
  },
  shape: { borderRadius: 8 },
  typography: { fontFamily: '"Segoe UI", Roboto, Arial, sans-serif' },
  components: { MuiButton: { defaultProps: { disableElevation: true } } },
});
