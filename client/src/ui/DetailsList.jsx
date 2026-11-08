import { Box, Typography } from '@mui/material';

// Read-only "label: value" pairs in a tidy responsive grid. items = [{ label, value }]. Empty values show "-".
export default function DetailsList({ items, columns = 2 }) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0,
        display: 'grid',
        gap: 2.5,
        gridTemplateColumns: { xs: '1fr', sm: `repeat(${columns}, minmax(0, 1fr))` },
      }}
    >
      {items.map(({ label, value }) => (
        <Box key={label} sx={{ minWidth: 0 }}>
          <Typography
            component="dt"
            variant="caption"
            color="text.secondary"
            sx={{ fontWeight: 600 }}
          >
            {label}
          </Typography>
          <Typography component="dd" sx={{ m: 0, mt: 0.25, overflowWrap: 'anywhere' }}>
            {value === undefined || value === null || value === '' ? '-' : value}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}
