import { Box } from '@mui/material';
import { palette } from './themeVars';

// The Wovn mark: a W with one thread running across it, over and under the strokes like a weave.
// tone="dark" is for dark backgrounds (the sidebar, the login panel), tone="light" for paper.
export default function WovnLogo({ size = 30, tone = 'dark', title }) {
  const stroke = (t) => (tone === 'dark' ? palette(t).sidebar?.contrastText ?? '#f1eee6' : palette(t).text.primary);
  const thread = (t) => palette(t).sidebar?.thread ?? palette(t).secondary.main;
  return (
    <Box
      component="svg"
      viewBox="0 0 30 30"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      sx={{ width: size, height: size, flexShrink: 0, display: 'block' }}
    >
      <Box
        component="path"
        d="M3 7 9 23 15 11 21 23 27 7"
        sx={{ fill: 'none', stroke, strokeWidth: 3.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}
      />
      <Box
        component="path"
        d="M1.5 15H10.6M15.4 15H22.4M25.8 15H28.5"
        sx={{ fill: 'none', stroke: thread, strokeWidth: 3.2, strokeLinecap: 'round' }}
      />
    </Box>
  );
}
