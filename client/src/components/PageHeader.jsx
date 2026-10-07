import { Box, Stack, Typography } from '@mui/material';

// Title block used at the top of a page: title, one-line description and optional actions on the right.
// `headingComponent` changes the heading level, for example 'h2' when the page already has an h1.
export default function PageHeader({ title, description, actions, headingComponent = 'h1' }) {
  return (
    <Stack
      direction={{ xs: 'column', md: 'row' }}
      spacing={2}
      sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-end' } }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography
          variant={headingComponent === 'h1' ? 'h4' : 'h5'}
          component={headingComponent}
          sx={{ fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.15 }}
        >
          {title}
        </Typography>
        {description && (
          <Typography color="textSecondary" sx={{ mt: 0.75, maxWidth: 640 }}>
            {description}
          </Typography>
        )}
      </Box>
      {actions && <Box sx={{ flexShrink: 0 }}>{actions}</Box>}
    </Stack>
  );
}
