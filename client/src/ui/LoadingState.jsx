import { Box, Skeleton, Stack } from '@mui/material';

// Skeleton placeholders. variant: 'page' (a header and blocks), 'list' (rows), 'cards' (a grid of cards).
export default function LoadingState({ variant = 'page', rows = 5 }) {
  if (variant === 'cards') {
    return (
      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
        }}
      >
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} variant="rounded" height={120} />
        ))}
      </Box>
    );
  }
  if (variant === 'list') {
    return (
      <Stack spacing={1} role="status" aria-label="Loading">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} variant="rounded" height={44} />
        ))}
      </Stack>
    );
  }
  return (
    <Stack spacing={2} role="status" aria-label="Loading">
      <Skeleton variant="text" width="35%" height={44} />
      <Skeleton variant="text" width="55%" />
      <Skeleton variant="rounded" height={160} />
      <Skeleton variant="rounded" height={160} />
    </Stack>
  );
}
