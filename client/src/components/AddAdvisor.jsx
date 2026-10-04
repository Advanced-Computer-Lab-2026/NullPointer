import React, { useState } from 'react';
import axios from 'axios';

export default function AddAdvisor() {
  const [gucEmail, setGucEmail] = useState('');
  const [message, setMessage] = useState('');
  const [advisorName, setAdvisorName] = useState('');

  const handleAddAdvisor = async (e) => {
    e.preventDefault();
    setMessage('');
    setAdvisorName('');

    try {
      const token = localStorage.getItem('token'); // Adjust based on your auth storage
      const response = await axios.post(
        '/api/advisors/add',
        { gucEmail },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (response.data.success) {
        setMessage('Advisor added successfully.');
        setAdvisorName(response.data.advisor.fullName);
      }
    } catch (error) {
      setMessage(error.response?.data?.message || 'Failed to add advisor.');
    }
  };

  return (
    <div style={{ padding: '20px' }}>
      <h3>Add Active Advisor</h3>
      <form onSubmit={handleAddAdvisor}>
        <div>
          <label>GUC Email: </label>
          <input
            type="email"
            value={gucEmail}
            onChange={(e) => setGucEmail(e.target.value)}
            placeholder="name@guc.edu.eg"
            required
          />
        </div>
        <button type="submit" style={{ marginTop: '10px' }}>Add Advisor</button>
      </form>
      {message && <p>{message}</p>}
      {advisorName && <p>Added Advisor: **{advisorName}**</p>}
    </div>
  );
}