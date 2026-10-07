import React, { useState } from 'react';
import axios from 'axios';

export default function ForgotPassword() {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');

  const handleRequestReset = async (e) => {
    e.preventDefault();
    try {
      const res = await axios.post('/api/auth/forgot-password', { email });
      setMessage(res.data.message);
      setStep(2);
    } catch (err) {
      setMessage(err.response?.data?.message || 'Error sending reset email');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    try {
      const res = await axios.post('/api/auth/reset-password', { email, otp, newPassword });
      setMessage(res.data.message);
    } catch (err) {
      setMessage(err.response?.data?.message || 'Error resetting password');
    }
  };

  return (
    <div style={{ maxWidth: '400px', margin: '40px auto', padding: '20px' }}>
      <h2>Password Reset</h2>
      {message && <p style={{ color: 'blue' }}>{message}</p>}
      
      {step === 1 ? (
        <form onSubmit={handleRequestReset}>
          <div>
            <label>Email Address:</label>
            <input 
              type="email" 
              value={email} 
              onChange={(e) => setEmail(e.target.value)} 
              required 
              style={{ display: 'block', width: '100%', margin: '10px 0', padding: '8px' }}
            />
          </div>
          <button type="submit" style={{ padding: '10px 15px' }}>Send OTP</button>
        </form>
      ) : (
        <form onSubmit={handleResetPassword}>
          <div>
            <label>OTP Code:</label>
            <input 
              type="text" 
              value={otp} 
              onChange={(e) => setOtp(e.target.value)} 
              required 
              style={{ display: 'block', width: '100%', margin: '10px 0', padding: '8px' }}
            />
          </div>
          <div>
            <label>New Password:</label>
            <input 
              type="password" 
              value={newPassword} 
              onChange={(e) => setNewPassword(e.target.value)} 
              required 
              style={{ display: 'block', width: '100%', margin: '10px 0', padding: '8px' }}
            />
          </div>
          <button type="submit" style={{ padding: '10px 15px' }}>Reset Password</button>
        </form>
      )}
    </div>
  );
}