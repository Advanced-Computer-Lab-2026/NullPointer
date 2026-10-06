import { useEffect, useState } from 'react';
import { Alert, Box, Button, Paper, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import http, { getErrorMessage } from '../api/http';
import useAuth from '../hooks/useAuth';
import AdvisorInfo from '../components/AdvisorInfo';
import { ROLES } from '../utils/constants';

// Temporary home page: greets the user and shows whether the API and database are reachable.
// Replace it with a real dashboard later.
export default function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    http
      .get('/health')
      .then((res) => setHealth(res.data.data))
      .catch((e) => setError(getErrorMessage(e)));
  }, []);

  return (
    <>
      <Typography variant="h5" component="h1" gutterBottom>
        Welcome, {user.fullName}
      </Typography>
      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" gutterBottom>
          System status
        </Typography>
        {error && <Alert severity="error">{error}</Alert>}
        {health && (
          <Alert severity={health.db === 'connected' ? 'success' : 'warning'}>
            API: {health.status} | Database: {health.db}
          </Alert>
        )}
      </Paper>

      {user?.role === ROLES.COORDINATOR && (
        <Paper sx={{ p: 2, mb: 2 }}>
          <Typography variant="subtitle2" gutterBottom>
            Advisor Management
          </Typography>
          <Box sx={{ display: 'flex', gap: 2, mt: 1 }}>
            <Button 
              variant="contained" 
              color="primary" 
              onClick={() => navigate('/add-advisor')}
            >
              Add Advisor
            </Button>
            <Button 
              variant="outlined" 
              color="error" 
              onClick={() => navigate('/remove-advisor')}
            >
              Remove Advisor
            </Button>
            <Button 
              variant="outlined" 
              color="primary" 
              onClick={() => navigate('/assign-advisor')}
            >
              Assign / Reassign Advisor
            </Button>
          </Box>
        </Paper>
      )}

      {user?.role === ROLES.ADVISING_STUDENT && <AdvisorInfo />}
    </>
  );
}