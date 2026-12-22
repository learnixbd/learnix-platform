import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, clearAuthTokens, getAccessToken, getDeviceId, setAuthTokens } from '../lib/api';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
  emailVerified: boolean;
  role: 'STUDENT' | 'ADMIN' | 'INSTRUCTOR';
  createdAt: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  loginWithGoogle: (idToken: string) => Promise<UserProfile>;
  register: (fullName: string, email: string, password: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    if (!getAccessToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<{ user: UserProfile }>('/auth/me');
      setUser(data.user);
    } catch {
      clearAuthTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    const data = await apiFetch<{
      user: UserProfile;
      accessToken: string;
      refreshToken: string;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        deviceId: getDeviceId(),
        deviceName: navigator.userAgent.slice(0, 80),
      }),
    });
    setAuthTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  };

  const loginWithGoogle = async (idToken: string) => {
    const data = await apiFetch<{
      user: UserProfile;
      accessToken: string;
      refreshToken: string;
    }>('/auth/google', {
      method: 'POST',
      body: JSON.stringify({
        idToken,
        deviceId: getDeviceId(),
        deviceName: navigator.userAgent.slice(0, 80),
      }),
    });
    setAuthTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  };

  const register = async (fullName: string, email: string, password: string) => {
    const data = await apiFetch<{
      user: UserProfile;
      accessToken: string;
      refreshToken: string;
    }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName,
        email,
        password,
        deviceId: getDeviceId(),
        deviceName: navigator.userAgent.slice(0, 80),
      }),
    });
    setAuthTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors during logout
    } finally {
      clearAuthTokens();
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, loginWithGoogle, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
