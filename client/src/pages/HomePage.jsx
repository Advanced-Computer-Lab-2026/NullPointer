import { useEffect, useState } from 'react';
import { Alert, Paper, Typography, Button, TextField } from '@mui/material';
import http, { getErrorMessage } from '../api/http';
import useAuth from '../hooks/useAuth';
import AdvisorInfo from '../components/AdvisorInfo';

export default function HomePage() {
  const { user } = useAuth();
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [gucEmail, setGucEmail] = useState('');

  if (!user) {
    return null;
  }

  useEffect(() => {
    http
      .get('/health')
      .then((res) => setHealth(res.data.data))
      .catch((e) => setError(getErrorMessage(e)));
  }, []);

  const handleAssignAdvisor = async () => {
    try {
      setError('');
      setActionMessage('');
      const res = await http.post('/advisors/add', { gucEmail });
      const advisorName = res.data.advisor?.fullName || res.data.advisor?.name || 'Advisor';
      setActionMessage(`Success: Assigned advisor ${advisorName}`);
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };

  return (
    <>
      <Typography variant="h5" component="h1" gutterBottom>
        Welcome, {user.fullName}
      </Typography>
      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" gutterBottom>
          System status
        </Typography>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {actionMessage && <Alert severity="success" sx={{ mb: 2 }}>{actionMessage}</Alert>}
        {health && (
          <Alert severity={health.db === 'connected' ? 'success' : 'warning'} sx={{ mb: 2 }}>
            API: {health.status} | Database: {health.db}
          </Alert>
        )}
        <TextField
          label="Advisor GUC Email"
          fullWidth
          margin="normal"
          value={gucEmail}
          onChange={(e) => setGucEmail(e.target.value)}
        />
        <Button variant="contained" onClick={handleAssignAdvisor} sx={{ mt: 2 }}>
          Assign Advisor
        </Button>
      </Paper>
      
      {user?.role === 'student' && <AdvisorInfo />}
    </>
  );
}