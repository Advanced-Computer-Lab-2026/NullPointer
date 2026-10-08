import React, { useState, useEffect } from 'react';
import { getAdvisorDropdownData, lookupAdvisor, assignAdvisor, removeAdvisor, removeAdvisorSystem, addAdvisorSystem } from '../api/advisor';

export default function AdvisorManagementPanel() {
  const [students, setStudents] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [selectedStudentEmail, setSelectedStudentEmail] = useState('');
  const [selectedAdvisorEmail, setSelectedAdvisorEmail] = useState('');
  
  // REQ-011 State
  const [addAdvisorEmailInput, setAddAdvisorEmailInput] = useState('');
  const [advisorPreview, setAdvisorPreview] = useState(null);

  // REQ-012 State
  const [removeAdvisorEmailInput, setRemoveAdvisorEmailInput] = useState('');

  const [message, setMessage] = useState({ type: '', text: '' });
  const [loading, setLoading] = useState(false);

  const fetchData = async () => {
    try {
      setLoading(true);
      const data = await getAdvisorDropdownData();
      setStudents(data.students || data.data?.students || []);
      setAdvisors(data.advisors || data.data?.advisors || []);
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Failed to load data' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleSystemAdd = async (e) => {
    e.preventDefault();
    if (!addAdvisorEmailInput) {
      setMessage({ type: 'error', text: 'Advisor GUC email is required.' });
      return;
    }
    try {
      const res = await addAdvisorSystem(addAdvisorEmailInput);
      setMessage({ type: 'success', text: res.message || 'Advisor added successfully.' });
      setAddAdvisorEmailInput('');
      fetchData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Error adding advisor' });
    }
  };

  const handleAdvisorLookup = async () => {
    setAdvisorPreview(null);
    if (!addAdvisorEmailInput.trim()) return;
    try {
      const advisor = await lookupAdvisor(addAdvisorEmailInput);
      setAdvisorPreview(advisor);
      setMessage({ type: '', text: '' });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Unable to find an available advisor with that email.' });
    }
  };

  const handleAssign = async (e) => {
    e.preventDefault();
    if (!selectedStudentEmail || !selectedAdvisorEmail) {
      setMessage({ type: 'error', text: 'Please select both a student and an active advisor.' });
      return;
    }
    try {
      const res = await assignAdvisor(selectedStudentEmail, selectedAdvisorEmail);
      setMessage({ type: 'success', text: res.message || 'Advisor assigned successfully.' });
      fetchData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Error assigning advisor' });
    }
  };

  const handleRemoveStudentAdvisor = async (studentEmail) => {
    if (!studentEmail) {
      setMessage({ type: 'error', text: 'Student email is required.' });
      return;
    }
    try {
      const res = await removeAdvisor(studentEmail);
      setMessage({ type: 'success', text: res.message || 'Advisor removed successfully.' });
      fetchData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Error removing advisor' });
    }
  };

  const handleSystemRemove = async (e) => {
    e.preventDefault();
    if (!removeAdvisorEmailInput) {
      setMessage({ type: 'error', text: 'Advisor GUC email is required for removal.' });
      return;
    }
    try {
      const res = await removeAdvisorSystem(removeAdvisorEmailInput);
      setMessage({ type: 'success', text: res.message || 'Advisor removed from system successfully.' });
      setRemoveAdvisorEmailInput('');
      fetchData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Error removing advisor from system' });
    }
  };

  return (
    <div style={{ padding: '2rem', maxWidth: '900px', margin: '0 auto' }}>
      <h2>Advisor Management Panel</h2>
      
      {message.text && (
        <div style={{ padding: '10px', marginBottom: '15px', background: message.type === 'error' ? '#ffe6e6' : '#e6ffe6', color: message.type === 'error' ? '#c00' : '#0c0' }}>
          {message.text}
        </div>
      )}

      {loading ? (
        <p>Loading...</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          
          {/* REQ-011: Add Advisor via GUC Email */}
          <form onSubmit={handleSystemAdd} style={{ background: '#f0f8ff', padding: '1.5rem', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <h3>REQ-011: Add Advisor via GUC Email</h3>
            <div>
              <label><strong>Advisor GUC Email:</strong></label>
              <input 
                type="email" 
                placeholder="advisor@guc.edu.eg" 
                value={addAdvisorEmailInput} 
                onChange={(e) => {
                  setAddAdvisorEmailInput(e.target.value);
                  setAdvisorPreview(null);
                }}
                onBlur={handleAdvisorLookup}
                style={{ width: '100%', padding: '8px', marginTop: '5px' }}
              />
              {advisorPreview && (
                <div style={{ marginTop: '8px' }}>
                  Advisor found: <strong>{advisorPreview.fullName}</strong> ({advisorPreview.email})
                </div>
              )}
            </div>
            <button type="submit" style={{ padding: '10px', background: '#0056b3', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}>
              Add Advisor to System
            </button>
          </form>

          {/* REQ-014: Assign or Reassign Advisor */}
          <form onSubmit={handleAssign} style={{ background: '#f9f9f9', padding: '1.5rem', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <h3>REQ-014: Assign or Reassign Advisor to Advising Student</h3>
            <div>
              <label><strong>Select Student:</strong></label>
              <select value={selectedStudentEmail} onChange={(e) => setSelectedStudentEmail(e.target.value)} style={{ width: '100%', padding: '8px', marginTop: '5px' }}>
                <option value="">-- Choose Student --</option>
                {students.map((s) => (
                  <option key={s._id} value={s.email}>{s.fullName} ({s.email})</option>
                ))}
              </select>
            </div>

            <div>
              <label><strong>Select Active Advisor:</strong></label>
              <select 
                value={selectedAdvisorEmail} 
                onChange={(e) => setSelectedAdvisorEmail(e.target.value)} 
                style={{ width: '100%', padding: '8px', marginTop: '5px' }}
              >
                <option value="">-- Choose Active Advisor --</option>
                {advisors.map((a) => (
                  <option key={a._id} value={a.email}>{a.fullName} ({a.email})</option>
                ))}
              </select>
            </div>

            <button type="submit" style={{ padding: '10px', background: '#0056b3', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}>
              Assign / Reassign Advisor
            </button>
          </form>

          {/* REQ-012: Remove Advisor from System */}
          <form onSubmit={handleSystemRemove} style={{ background: '#fff0f0', padding: '1.5rem', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <h3>REQ-012: Remove Advisor from System</h3>
            <div>
              <label><strong>Advisor GUC Email to Remove:</strong></label>
              <input 
                type="email" 
                placeholder="advisor@guc.edu.eg" 
                value={removeAdvisorEmailInput} 
                onChange={(e) => setRemoveAdvisorEmailInput(e.target.value)} 
                style={{ width: '100%', padding: '8px', marginTop: '5px' }}
              />
            </div>
            <button type="submit" style={{ padding: '10px', background: '#c00', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}>
              Remove Advisor from System (Preserve History)
            </button>
          </form>

          <h3>Current Assignments & History</h3>
          <div style={{ maxHeight: '400px', overflowY: 'auto', border: '1px solid #ddd' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#f4f4f4', textAlign: 'left', position: 'sticky', top: 0, zIndex: 1 }}>
                  <th style={{ padding: '8px', border: '1px solid #ddd' }}>Student Name</th>
                  <th style={{ padding: '8px', border: '1px solid #ddd' }}>Student Email</th>
                  <th style={{ padding: '8px', border: '1px solid #ddd' }}>Assigned Advisor</th>
                  <th style={{ padding: '8px', border: '1px solid #ddd' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const matchedAdvisor = advisors.find((a) => a._id === s.advisor);
                  return (
                    <tr key={s._id}>
                      <td style={{ padding: '8px', border: '1px solid #ddd' }}>{s.fullName}</td>
                      <td style={{ padding: '8px', border: '1px solid #ddd' }}>{s.email}</td>
                      <td style={{ padding: '8px', border: '1px solid #ddd' }}>{matchedAdvisor ? `${matchedAdvisor.fullName} (${matchedAdvisor.email})` : 'None'}</td>
                      <td style={{ padding: '8px', border: '1px solid #ddd' }}>
                        {matchedAdvisor && (
                          <button 
                            onClick={() => handleRemoveStudentAdvisor(s.email)} 
                            style={{ background: '#c00', color: '#fff', border: 'none', padding: '5px 10px', cursor: 'pointer' }}
                          >
                            Unassign Advisor
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}