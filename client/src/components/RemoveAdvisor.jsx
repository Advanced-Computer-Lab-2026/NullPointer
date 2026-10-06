import React, { useState } from 'react';
import http, { getErrorMessage } from '../api/http';

export default function RemoveAdvisor() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const handleRemove = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    setError(null);

    try {
      const response = await http.patch('/advisor/remove', { email });
      setMessage(response.data.message || 'Advisor removed successfully.');
      setEmail('');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="remove-advisor-panel" style={{ padding: '20px', maxWidth: '400px' }}>
      <h3>Remove Advisor</h3>
      <form onSubmit={handleRemove}>
        <div style={{ marginBottom: '12px' }}>
          <label htmlFor="remove-advisor-email" style={{ display: 'block', marginBottom: '6px' }}>
            Advisor GUC Email
          </label>
          <input
            id="remove-advisor-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="advisor@guc.edu.eg"
            required
            style={{ width: '100%', padding: '8px' }}
          />
        </div>
        <button type="submit" disabled={loading} style={{ padding: '8px 16px' }}>
          {loading ? 'Processing...' : 'Remove Advisor'}
        </button>
      </form>
      {message && <p style={{ color: 'green', marginTop: '10px' }}>{message}</p>}
      {error && <p style={{ color: 'red', marginTop: '10px' }}>{error}</p>}
    </div>
  );
}