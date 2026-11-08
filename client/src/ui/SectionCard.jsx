import { Box, Card, CardContent, Divider, Stack, Typography } from '@mui/material';

// A titled block inside a page. Pages are built from SectionCards, not from loose Papers.
// `flush` removes the inner padding (use it around a DataTable).
export default function SectionCard({ title, description, actions, children, flush = false }) {
  return (
    <Card>
      {(title || actions) && (
        <>
          <Stack
            direction="row"
            sx={{
              px: 2.5,
              py: 1.75,
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 2,
            }}
          >
            <Box sx={{ minWidth: 0 }}>
              {title && <Typography variant="h6">{title}</Typography>}
              {description && (
                <Typography variant="body2" color="text.secondary">
                  {description}
                </Typography>
              )}
            </Box>
            {actions && (
              <Stack direction="row" spacing={1}>
                {actions}
              </Stack>
            )}
          </Stack>
          <Divider />
        </>
      )}
      <CardContent
        sx={flush ? { p: 0, '&:last-child': { pb: 0 } } : { p: 2.5, '&:last-child': { pb: 2.5 } }}
      >
        {children}
      </CardContent>
    </Card>
  );
}
