import { Box, Stack, Typography } from '@mui/material';

// Title block at the top of EVERY page: title, one-line description, optional status chips (meta) and actions on the right.
// The Back button and breadcrumbs above it come from the layout automatically; do not build your own.
// `headingComponent` changes the heading level, for example 'h2' when the page already has an h1.
export default function PageHeader({ title, description, actions, meta, headingComponent = 'h1' }) {
  return (
    <Stack
      direction={{ xs: 'column', md: 'row' }}
      spacing={2}
      sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-end' } }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}>
          <Typography
            variant={headingComponent === 'h1' ? 'h4' : 'h5'}
            component={headingComponent}
            sx={{ lineHeight: 1.1 }}
          >
            {title}
          </Typography>
          {meta}
        </Stack>
        {description && (
          <Typography color="text.secondary" sx={{ mt: 1, maxWidth: 720 }}>
            {description}
          </Typography>
        )}
      </Box>
      {actions && (
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0, flexWrap: 'wrap', rowGap: 1, alignItems: 'center' }}>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}
