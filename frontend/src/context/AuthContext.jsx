import React, { createContext, useState, useEffect } from 'react';
import apiClient, { clearApiCaches } from '../api/apiClient';

export const AuthContext = createContext();

function readCachedUser() {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export const AuthProvider = ({ children }) => {
  const initialToken = localStorage.getItem('token') || null;
  const initialCachedUser = initialToken ? readCachedUser() : null;

  const [user, setUser] = useState(initialCachedUser);
  const [token, setToken] = useState(initialToken);
  // Render immediately if cached user & token exist instead of blocking on /auth/me waterfall
  const [loading, setLoading] = useState(Boolean(initialToken && !initialCachedUser));

  useEffect(() => {
    const verifyUser = async () => {
      if (token) {
        try {
          const res = await apiClient.get('/auth/me');
          setUser(res.data.user);
          localStorage.setItem('user', JSON.stringify(res.data.user));
        } catch (error) {
          console.error("Token verification failed:", error);
          logout();
        }
      }
      setLoading(false);
    };

    verifyUser();
  }, [token]);

  const login = async (email, password) => {
    clearApiCaches();
    const res = await apiClient.post('/auth/login', { email, password });
    if (res.data.success) {
      setToken(res.data.token);
      setUser(res.data.user);
      localStorage.setItem('token', res.data.token);
      localStorage.setItem('user', JSON.stringify(res.data.user));
      return res.data.user;
    }
    return null;
  };

  const loginWithPin = async (role, pin) => {
    clearApiCaches();
    const res = await apiClient.post('/auth/pin-login', { role, pin });
    if (res.data.success) {
      setToken(res.data.token);
      setUser(res.data.user);
      localStorage.setItem('token', res.data.token);
      localStorage.setItem('user', JSON.stringify(res.data.user));
      return res.data.user;
    }
    return null;
  };

  const logout = () => {
    clearApiCaches();
    setUser(null);
    setToken(null);
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, loginWithPin, logout }}>
      {children}
    </AuthContext.Provider>
  );
};
