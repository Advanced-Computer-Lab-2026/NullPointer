import { Link } from 'react-router-dom';
import { Box, Typography } from '@mui/material';

export default function NotFoundPage() {
  return (
    <Box sx={{ p: 4 }}>
      <Typography variant="h5" gutterBottom>
        Page not found
      </Typography>
      <Link to="/">Go to the home page</Link>
    </Box>
  );
}
