import React, { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';

export default function ForgotPassword() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [step, setStep] = useState(1);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleSendOtp = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      const res = await axios.post('/api/auth/forgot-password', { email });
      setMessage(res.data.message);
      setStep(2); // Move to OTP verification step instead of calling undefined 'next()'
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to send OTP');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      const res = await axios.post('/api/auth/reset-password', { email, otp, newPassword });
      navigate('/login', {
        replace: true,
        state: { message: res.data.message || 'Password reset successfully. You can now log in.' },
      });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to reset password');
    }
  };

  return (
    <div style={{ padding: '2rem' }}>
      <h2>Password Reset</h2>
      {message && <p style={{ color: 'blue' }}>{message}</p>}
      {error && <p style={{ color: 'red' }}>{error}</p>}

      {step === 1 ? (
        <form onSubmit={handleSendOtp}>
          <label>Email Address:</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            style={{ display: 'block', margin: '1rem 0', padding: '0.5rem', width: '300px' }}
          />
          <button type="submit" style={{ padding: '0.5rem 1rem' }}>
            Send OTP
          </button>
        </form>
      ) : (
        <form onSubmit={handleResetPassword}>
          <label>OTP Code:</label>
          <input
            type="text"
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
            required
            style={{ display: 'block', margin: '1rem 0', padding: '0.5rem', width: '300px' }}
          />
          <label>New Password:</label>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            style={{ display: 'block', margin: '1rem 0', padding: '0.5rem', width: '300px' }}
          />
          <button type="submit" style={{ padding: '0.5rem 1rem' }}>
            Reset Password
          </button>
        </form>
      )}
    </div>
  );
}
