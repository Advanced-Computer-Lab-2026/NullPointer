import { Box, Stack, Typography } from '@mui/material';

// Title block at the top of EVERY page: title, one-line description, optional status chips (meta) and actions on the right.
// The breadcrumbs above it come from the layout automatically; do not build your own.
// `headingComponent` changes the heading level, for example 'h2' when the page already has an h1.
// `count` (list pages): the number of records ("24 students"), always at the far right of the title's line. When the
// page also has actions, they move under the count, at the right of the description.
export default function PageHeader({ title, description, actions, meta, count, headingComponent = 'h1' }) {
  const heading = (
    <Stack direction="row" useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.75 }}>
      <Typography
        variant={headingComponent === 'h1' ? 'h4' : 'h5'}
        component={headingComponent}
        sx={{ lineHeight: 1.1 }}
      >
        {title}
      </Typography>
      {meta}
      {count && (
        <Typography
          role="status"
          sx={{ ml: 'auto', fontSize: 14, fontWeight: 600, color: 'text.secondary', whiteSpace: 'nowrap' }}
        >
          {count}
        </Typography>
      )}
    </Stack>
  );
  const text = description && (
    <Typography color="text.secondary" sx={{ mt: 1, maxWidth: 720 }}>
      {description}
    </Typography>
  );
  const buttons = actions && (
    <Stack direction="row" useFlexGap spacing={1} sx={{ flexShrink: 0, flexWrap: 'wrap', rowGap: 1, alignItems: 'center' }}>
      {actions}
    </Stack>
  );

  if (count) {
    return (
      <Box>
        {heading}
        {(text || buttons) && (
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-end' } }}
          >
            <Box sx={{ minWidth: 0 }}>{text}</Box>
            {buttons}
          </Stack>
        )}
      </Box>
    );
  }

  return (
    <Stack
      direction={{ xs: 'column', md: 'row' }}
      spacing={2}
      sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-end' } }}
    >
      <Box sx={{ minWidth: 0 }}>
        {heading}
        {text}
      </Box>
      {buttons}
    </Stack>
  );
}
