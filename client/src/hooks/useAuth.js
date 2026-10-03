import { useContext } from 'react';
import { AuthContext } from '../context/AuthContext';

// const { user, login, logout } = useAuth();   user = { id, email, fullName, role } or null
export default function useAuth() {
  return useContext(AuthContext);
}
