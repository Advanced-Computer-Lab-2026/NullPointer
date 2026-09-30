import { createContext } from 'react';

// Holds { user, loading, login, logout, isAuthenticated }. Provided by AuthProvider, read with the useAuth hook.
export const AuthContext = createContext(null);
