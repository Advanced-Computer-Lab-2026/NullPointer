import { Box, Typography } from '@mui/material';
import { palette } from './themeVars';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';

// Shown when a list or section has no data. Always say what the area is for and, when possible, what to do next.
export default function EmptyState({ title = 'Nothing here yet', description, action, icon: Icon = InboxOutlinedIcon }) {
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        gap: 1,
        px: 3,
        py: 6,
      }}
    >
      <Box
        sx={{
          display: 'grid',
          placeItems: 'center',
          width: 56,
          height: 56,
          borderRadius: '50%',
          border: '1.5px dashed',
          borderColor: (t) => palette(t).seam ?? palette(t).divider,
          bgcolor: 'background.paper',
          color: (t) => palette(t).thread?.ink ?? palette(t).text.secondary,
        }}
      >
        <Icon fontSize="large" />
      </Box>
      <Typography variant="subtitle1">{title}</Typography>
      {description && (
        <Typography color="text.secondary" sx={{ maxWidth: 420 }}>
          {description}
        </Typography>
      )}
      {action && <Box sx={{ mt: 1 }}>{action}</Box>}
    </Box>
  );
}
