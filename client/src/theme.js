import '@fontsource-variable/inter';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/jetbrains-mono';
import { createTheme } from '@mui/material/styles';

// Wovn, "Your semester, woven together". The ONE place for colours, fonts, spacing and component defaults.
// Pages never use hex colours or their own fonts: they use theme names (primary.main, text.secondary, thread.main,
// seam ...) and the components in src/ui/. Light and dark mode are both defined here.
//
// Direction "Ink and Thread": an ink sidebar on warm paper, and one orange thread that stitches the UI together
// (the active link, what is happening now, the next deadline). Sections are flat: a heading over a dashed seam.
const FONT = '"Inter Variable", "Segoe UI", Roboto, Arial, sans-serif';
const FONT_DISPLAY = '"Bricolage Grotesque Variable", "Inter Variable", "Segoe UI", Arial, sans-serif';
const FONT_MONO = '"JetBrains Mono Variable", ui-monospace, "Cascadia Mono", Consolas, monospace';

// Soft background for a coloured chip or alert: the colour at low opacity, works in both modes.
const soft = (t, color, amount = 0.14) => `rgba(${t.vars.palette[color].mainChannel} / ${amount})`;
const TONED = ['primary', 'secondary', 'success', 'warning', 'error', 'info'];

const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'class' },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: '#1c2033', light: '#3a3f5c', dark: '#10131f', contrastText: '#ffffff' },
        secondary: { main: '#b4561a', light: '#e07a2e', dark: '#8a3f0e', contrastText: '#ffffff' },
        success: { main: '#2e7a4c', contrastText: '#ffffff' },
        warning: { main: '#8f5400', contrastText: '#ffffff' },
        error: { main: '#a8332b', contrastText: '#ffffff' },
        info: { main: '#2b5594', contrastText: '#ffffff' },
        background: { default: '#f5f2ea', paper: '#fffdf8' },
        text: { primary: '#181a23', secondary: '#5c5d67' },
        divider: '#e1dcce',
        // The thread: the one accent colour. main = fills and lines, ink = text on paper, soft = tinted backgrounds.
        thread: { main: '#e07a2e', ink: '#9c4a0e', soft: '#f8e2cf', contrastText: '#1f0d02' },
        // The dashed stitch line under section headings, around stat tiles and patches.
        seam: '#cbc3b0',
        sidebar: { main: '#161925', contrastText: '#f1eee6', muted: '#a09faa', active: '#232738', thread: '#f08a3e' },
        // Timetable colours, one per slot type (lecture, tutorial, lab). Read them through slotTone().
        slot: {
          lecture: { main: '#2b4a8a', bg: '#e2e8f4', border: '#a9b8d9' },
          tutorial: { main: '#2e7a4c', bg: '#e0efe4', border: '#a6cdb2' },
          lab: { main: '#9c4a0e', bg: '#f8e2cf', border: '#e3b18c' },
          other: { main: '#5c5d67', bg: '#ece8dd', border: '#cbc3b0' },
        },
      },
    },
    dark: {
      palette: {
        primary: { main: '#f08a3e', light: '#f6a56a', dark: '#c96a22', contrastText: '#1f0d02' },
        secondary: { main: '#f6a56a', light: '#f9c094', dark: '#e07a2e', contrastText: '#1f0d02' },
        success: { main: '#74cc96', contrastText: '#0c1f13' },
        warning: { main: '#f5b85e', contrastText: '#2a1a00' },
        error: { main: '#f28b82', contrastText: '#2a0a07' },
        info: { main: '#93b6f0', contrastText: '#0b1630' },
        background: { default: '#11131b', paper: '#1a1d28' },
        text: { primary: '#f1eee6', secondary: '#a6a5af' },
        divider: '#2b2f3e',
        thread: { main: '#f08a3e', ink: '#f6a56a', soft: '#36231a', contrastText: '#1f0d02' },
        seam: '#3a3f52',
        sidebar: { main: '#0b0d13', contrastText: '#f1eee6', muted: '#8f8e99', active: '#1c2030', thread: '#f08a3e' },
        slot: {
          lecture: { main: '#93b6f0', bg: '#1d2840', border: '#3e5585' },
          tutorial: { main: '#74cc96', bg: '#1b3125', border: '#3a6b4c' },
          lab: { main: '#f6a56a', bg: '#36231a', border: '#7a4a2c' },
          other: { main: '#a6a5af', bg: '#24283a', border: '#3a3f52' },
        },
      },
    },
  },
  shape: { borderRadius: 10 },
  spacing: 8,
  typography: {
    fontFamily: FONT,
    fontFamilyDisplay: FONT_DISPLAY,
    fontFamilyMono: FONT_MONO,
    h1: { fontFamily: FONT_DISPLAY, fontWeight: 750, letterSpacing: '-0.035em' },
    h2: { fontFamily: FONT_DISPLAY, fontWeight: 750, letterSpacing: '-0.03em' },
    h3: { fontFamily: FONT_DISPLAY, fontWeight: 700, letterSpacing: '-0.03em' },
    h4: { fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: '1.9rem', letterSpacing: '-0.03em' },
    h5: { fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: '1.45rem', letterSpacing: '-0.02em' },
    h6: { fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: '1.05rem', letterSpacing: '-0.01em' },
    subtitle1: { fontWeight: 600 },
    subtitle2: { fontWeight: 600 },
    overline: { fontWeight: 700, letterSpacing: '0.1em', lineHeight: 1.6 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: (t) => ({
        // Always reserve the page scrollbar's space, so opening a panel (it makes the page taller) never shifts the layout.
        html: { scrollbarGutter: 'stable' },
        // MUI adds padding-right to <body> while a menu or dialog is open, to make up for the scrollbar it hides. The
        // gutter above already keeps that space, so the padding would shift the page left a second time.
        body: { fontFeatureSettings: '"cv11", "ss01"', paddingRight: '0 !important' },
        '::selection': { backgroundColor: t.vars.palette.thread.soft },
        // Scrollbars: thin, a seam-coloured thumb on no track, so they sit quietly on the paper in both modes.
        // Firefox and current Chrome/Edge read scrollbar-color; Safari reads the ::-webkit-scrollbar rules.
        '*': { scrollbarWidth: 'thin', scrollbarColor: `${t.vars.palette.seam} transparent` },
        '*::-webkit-scrollbar': { width: 10, height: 10 },
        '*::-webkit-scrollbar-track': { backgroundColor: 'transparent' },
        '*::-webkit-scrollbar-thumb': {
          backgroundColor: t.vars.palette.seam,
          borderRadius: 8,
          border: '3px solid transparent',
          backgroundClip: 'content-box',
        },
        '*::-webkit-scrollbar-thumb:hover': { backgroundColor: t.vars.palette.text.secondary },
        '*::-webkit-scrollbar-corner': { backgroundColor: 'transparent' },
      }),
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 8, paddingInline: 16 },
        sizeMedium: { minHeight: 40 },
        outlined: ({ theme: t, ownerState }) =>
          ownerState.color === 'primary' || ownerState.color === 'inherit'
            ? { borderColor: t.vars.palette.seam, color: t.vars.palette.text.primary }
            : {},
      },
    },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 8 } } },
    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: 'none' },
        outlined: ({ theme: t }) => ({ borderColor: t.vars.palette.divider }),
      },
    },
    MuiCard: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: { root: { borderRadius: 12 } },
    },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiFormControl: { defaultProps: { size: 'small' } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          backgroundColor: t.vars.palette.background.paper,
          '& .MuiOutlinedInput-notchedOutline': { borderColor: t.vars.palette.seam },
        }),
      },
    },
    MuiChip: {
      styleOverrides: {
        root: ({ theme: t, ownerState }) => ({
          fontWeight: 600,
          borderRadius: 6,
          ...(ownerState.variant === 'filled' &&
            TONED.includes(ownerState.color) && {
              backgroundColor: soft(t, ownerState.color),
              color: t.vars.palette[ownerState.color].main,
            }),
          ...(ownerState.variant === 'outlined' &&
            (!ownerState.color || ownerState.color === 'default') && { borderColor: t.vars.palette.seam }),
        }),
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: { borderRadius: 10 },
        standard: ({ theme: t, ownerState }) => ({
          backgroundColor: soft(t, ownerState.severity ?? 'info', 0.12),
          color: t.vars.palette.text.primary,
          '& .MuiAlert-icon': { color: t.vars.palette[ownerState.severity ?? 'info'].main },
        }),
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: ({ theme: t }) => ({ borderBottomColor: t.vars.palette.divider }),
        head: ({ theme: t }) => ({
          fontWeight: 700,
          fontSize: '0.72rem',
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: t.vars.palette.text.secondary,
          backgroundColor: t.vars.palette.background.default,
        }),
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: ({ theme: t }) => ({ '&.MuiTableRow-hover:hover': { backgroundColor: soft(t, 'secondary', 0.06) } }),
      },
    },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 14 } } },
    MuiDialogTitle: {
      styleOverrides: { root: { fontFamily: FONT_DISPLAY, fontWeight: 700, letterSpacing: '-0.015em' } },
    },
    MuiMenu: { styleOverrides: { paper: { borderRadius: 10 } } },
    MuiTooltip: { defaultProps: { arrow: true } },
    MuiStepIcon: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          color: t.vars.palette.seam,
          '&.Mui-active': { color: t.vars.palette.thread.main },
          '&.Mui-completed': { color: t.vars.palette.primary.main },
        }),
      },
    },
    MuiPaginationItem: { styleOverrides: { root: { borderRadius: 8 } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600 } } },
    MuiTabs: {
      styleOverrides: { indicator: ({ theme: t }) => ({ backgroundColor: t.vars.palette.thread.main, height: 3 }) },
    },
  },
});

export default theme;