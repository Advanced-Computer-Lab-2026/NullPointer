import { useEffect, useState } from 'react';
import { Alert, Container, Typography } from '@mui/material';
import http, { getErrorMessage } from '../api/http';

// Temporary page that proves frontend -> backend -> database works. Replace it once real pages exist.
export default function HomePage() {
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    http
      .get('/health')
      .then((res) => setHealth(res.data.data))
      .catch((e) => setError(getErrorMessage(e)));
  }, []);

  return (
    <Container sx={{ py: 4 }}>
      <Typography variant="h4" gutterBottom>
        University Scheduling System
      </Typography>
      {error && <Alert severity="error">{error}</Alert>}
      {health && (
        <Alert severity={health.db === 'connected' ? 'success' : 'warning'}>
          API: {health.status} | Database: {health.db}
        </Alert>
      )}
    </Container>
  );
}
