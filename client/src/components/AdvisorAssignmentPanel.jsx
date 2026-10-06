import React, { useState, useEffect } from 'react';
import axios from 'axios';

export default function AdvisorAssignmentPanel() {
  const [students, setStudents] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [selectedStudent, setSelectedStudent] = useState('');
  const [selectedAdvisor, setSelectedAdvisor] = useState('');
  const [message, setMessage] = useState({ text: '', type: '' });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchData(false);
  }, []);

  const fetchData = async (resetMessage = true) => {
    try {
      const token = localStorage.getItem('token') || localStorage.getItem('jwt') || localStorage.getItem('accessToken');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      const [studentsRes, advisorsRes] = await Promise.all([
        axios.get('/api/advising-students', { headers, withCredentials: true }).catch(() => ({ data: { data: [] } })),
        axios.get('/api/advisor')
      ]);

      setStudents(studentsRes.data.data || []);
      setAdvisors(advisorsRes.data.data || []);
      if (resetMessage) {
        setMessage({ text: '', type: '' });
      }
    } catch (err) {
      console.error('Failed to load data', err);
      setMessage({ 
        text: err.response?.data?.message || 'Failed to load data.', 
        type: 'error' 
      });
    }
  };

  const handleAssign = async (e) => {
    e.preventDefault();
    if (!selectedStudent || !selectedAdvisor) {
      setMessage({ text: 'Please select both a student and an advisor.', type: 'error' });
      return;
    }

    setLoading(true);
    setMessage({ text: '', type: '' });

    try {
      const token = localStorage.getItem('token') || localStorage.getItem('jwt') || localStorage.getItem('accessToken');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      const res = await axios.patch(
        `/api/advising-students/${selectedStudent}/assign-advisor`,
        { advisorId: selectedAdvisor },
        { headers, withCredentials: true }
      );

      setMessage({ text: res.data.message || 'Advisor assigned successfully!', type: 'success' });
      fetchData(false); // Refreshes data without clearing the success message
    } catch (err) {
      setMessage({ 
        text: err.response?.data?.message || 'Failed to assign advisor.', 
        type: 'error' 
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 max-w-xl mx-auto bg-white rounded-xl shadow-md space-y-4">
      <h2 className="text-xl font-bold text-gray-800">Assign / Reassign Advisor</h2>
      
      {message.text && (
        <div className={`p-3 rounded ${message.type === 'error' ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
          {message.text}
        </div>
      )}

      <form onSubmit={handleAssign} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700">Select Advising Student</label>
          <select 
            value={selectedStudent} 
            onChange={(e) => setSelectedStudent(e.target.value)}
            className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
          >
            <option value="">-- Choose Student --</option>
            {students.map((student) => (
              <option key={student._id} value={student._id}>
                {student.studentId} - Current Advisor: {student.advisor ? student.advisor.fullName || 'Assigned' : 'None'}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700">Select New Advisor</label>
          <select 
            value={selectedAdvisor} 
            onChange={(e) => setSelectedAdvisor(e.target.value)}
            className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
          >
            <option value="">-- Choose Advisor --</option>
            {advisors.map((advisor) => (
              <option key={advisor._id} value={advisor.user?._id || advisor._id}>
                {advisor.user?.fullName || advisor.user?.email || 'Unnamed Advisor'}
              </option>
            ))}
          </select>
        </div>

        <button 
          type="submit" 
          disabled={loading}
          className="w-full bg-blue-600 text-white p-2 rounded-md hover:bg-blue-700 disabled:opacity-50"
        >
          {loading ? 'Processing...' : 'Confirm Assignment'}
        </button>
      </form>
    </div>
  );
}