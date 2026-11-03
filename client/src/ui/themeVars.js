// Reads the palette from a theme inside an sx callback. Works with the app theme (CSS variables) and with a plain
// default theme (tests that render a page without our ThemeProvider).
//   sx={{ bgcolor: (t) => palette(t).sidebar?.main }}
export const palette = (theme) => (theme.vars ?? theme).palette;
