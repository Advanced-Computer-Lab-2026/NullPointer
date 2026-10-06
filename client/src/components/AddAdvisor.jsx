import React, { useState } from 'react';
import http, { getErrorMessage } from '../api/http';

export default function AddAdvisor() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [advisorName, setAdvisorName] = useState(null);
  const [error, setError] = useState(null);

  const handleAdd = async (e) => {
    e.preventDefault();
    setLoading(true);
    setAdvisorName(null);
    setError(null);

    try {
      const response = await http.post('/advisor', { email });
      setAdvisorName(
        response.data.data?.fullName || 
        response.data.fullName || 
        response.data.data?.name || 
        response.data.name
      );
      setEmail('');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ padding: '20px', maxWidth: '400px' }}>
      <h3>Add New Advisor</h3>
      <form onSubmit={handleAdd}>
        <div style={{ marginBottom: '12px' }}>
          <label htmlFor="advisor-email" style={{ display: 'block', marginBottom: '6px' }}>
            Advisor GUC Email
          </label>
          <input
            id="advisor-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="advisor@guc.edu.eg"
            required
            style={{ width: '100%', padding: '8px' }}
          />
        </div>
        <button type="submit" disabled={loading} style={{ padding: '8px 16px' }}>
          {loading ? 'Processing...' : 'Add Advisor'}
        </button>
      </form>
      {advisorName && (
        <p style={{ color: 'green', marginTop: '10px' }}>
          Advisor added successfully: <strong>{advisorName}</strong>
        </p>
      )}
      {error && <p style={{ color: 'red', marginTop: '10px' }}>{error}</p>}
    </div>
  );
}