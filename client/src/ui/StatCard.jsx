import { Link as RouterLink } from 'react-router-dom';
import { Box, Card, CardActionArea, Stack, Typography } from '@mui/material';

// A number or short status with a label, for dashboards. Pass `to` to make the whole card a link.
// tone: primary | secondary | success | warning | error | info
export default function StatCard({ label, value, hint, icon: Icon, tone = 'primary', to }) {
  const body = (
    <Stack direction="row" spacing={2} sx={{ p: 2.25, alignItems: 'center' }}>
      {Icon && (
        <Box
          sx={{
            display: 'grid',
            placeItems: 'center',
            width: 46,
            height: 46,
            flexShrink: 0,
            borderRadius: 3,
            color: `${tone}.main`,
            bgcolor: 'action.hover',
          }}
        >
          <Icon />
        </Box>
      )}
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
        <Typography variant="h5" sx={{ lineHeight: 1.2 }}>
          {value}
        </Typography>
        {hint && (
          <Typography variant="caption" color="text.secondary">
            {hint}
          </Typography>
        )}
      </Box>
    </Stack>
  );
  return (
    <Card>
      {to ? (
        <CardActionArea component={RouterLink} to={to}>
          {body}
        </CardActionArea>
      ) : (
        body
      )}
    </Card>
  );
}
