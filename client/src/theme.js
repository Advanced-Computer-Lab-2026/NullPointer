import '@fontsource-variable/inter';
import { createTheme } from '@mui/material/styles';

// The ONE place for colours, fonts, spacing and component defaults (UI/UX is graded in Sprint 2).
// Pages never use hex colours or their own fonts: they use theme colours (primary, success, text.secondary, ...)
// and the components in src/ui/. Light and dark mode are both defined here.
const FONT = '"Inter Variable", "Segoe UI", Roboto, Arial, sans-serif';

const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'class' },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: '#3a4fd7', light: '#6b7cf0', dark: '#2a3aa8', contrastText: '#ffffff' },
        secondary: { main: '#0f9d8a', contrastText: '#ffffff' },
        success: { main: '#1b9a5f' },
        warning: { main: '#c97a00' },
        error: { main: '#d03a45' },
        info: { main: '#2480d1' },
        background: { default: '#f3f5fb', paper: '#ffffff' },
        text: { primary: '#141a33', secondary: '#586079' },
        divider: '#e3e7f2',
        sidebar: { main: '#10173a', contrastText: '#e8ebfa', muted: '#9aa3cf', active: '#1f2a66' },
      },
    },
    dark: {
      palette: {
        primary: { main: '#8497ff', light: '#a6b3ff', dark: '#6577e6', contrastText: '#0b1030' },
        secondary: { main: '#35c4ae', contrastText: '#06201b' },
        success: { main: '#43c183' },
        warning: { main: '#f0a63a' },
        error: { main: '#ef6b74' },
        info: { main: '#5ab0f2' },
        background: { default: '#0b1020', paper: '#141a31' },
        text: { primary: '#eef0fb', secondary: '#a4acc9' },
        divider: '#252d4d',
        sidebar: { main: '#080c1d', contrastText: '#e8ebfa', muted: '#8089b5', active: '#1a2252' },
      },
    },
  },
  shape: { borderRadius: 12 },
  spacing: 8,
  typography: {
    fontFamily: FONT,
    h4: { fontWeight: 700, letterSpacing: '-0.02em' },
    h5: { fontWeight: 700, letterSpacing: '-0.01em' },
    h6: { fontWeight: 650 },
    subtitle1: { fontWeight: 600 },
    subtitle2: { fontWeight: 600 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { borderRadius: 10, paddingInline: 16 } },
    },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiCard: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: { root: { borderRadius: 14 } },
    },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiFormControl: { defaultProps: { size: 'small' } },
    MuiChip: { styleOverrides: { root: { fontWeight: 600 } } },
    MuiTableCell: {
      styleOverrides: {
        head: ({ theme: t }) => ({
          fontWeight: 700,
          fontSize: '0.78rem',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          color: t.vars.palette.text.secondary,
          backgroundColor: t.vars.palette.background.default,
        }),
      },
    },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 16 } } },
    MuiTooltip: { defaultProps: { arrow: true } },
  },
});

export default theme;
