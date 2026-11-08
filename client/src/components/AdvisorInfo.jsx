import React, { useState, useEffect } from 'react';
import { Paper, Typography, CircularProgress, Alert } from '@mui/material';
import http, { getErrorMessage } from '../api/http';

export default function AdvisorInfo() {
  const [advisor, setAdvisor] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    http
      .get('/advisors/my-advisor')
      .then((res) => {
        setAdvisor(res.data.advisor);
        setLoading(false);
      })
      .catch((err) => {
        setError(getErrorMessage(err));
        setLoading(false);
      });
  }, []);

  if (loading) return <CircularProgress sx={{ mt: 2 }} />;
  if (error)
    return (
      <Alert severity="error" sx={{ mt: 2 }}>
        Error: {error}
      </Alert>
    );

  return (
    <Paper sx={{ p: 2, mt: 2 }}>
      <Typography variant="subtitle2" gutterBottom>
        My Academic Advisor
      </Typography>
      {advisor ? (
        <div>
          <Typography variant="body1">
            <strong>Name:</strong> {advisor.fullName}
          </Typography>
          <Typography variant="body1">
            <strong>Email:</strong> {advisor.email}
          </Typography>
        </div>
      ) : (
        <Typography variant="body2">No advisor assigned.</Typography>
      )}
    </Paper>
  );
}
