import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  apiFetch,
  clearAuthTokens,
  createSignedDeviceProof,
  setAuthTokens,
} from '../lib/api';

import { GoogleAuthCredential } from '../lib/googleAuth';

export interface AcademicProfile {
  stream: string;
  level?: string;
  version?: string;
  batch?: string;
  group?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
  onboardingCompleted?: boolean;
  communityJoined?: boolean;
  academicProfile?: AcademicProfile | null;
  googleLinked?: boolean;
  googleId?: string | null;
  hasPassword?: boolean;
  authProvider?: string;
  emailVerified: boolean;
  role: 'STUDENT' | 'ADMIN' | 'INSTRUCTOR';
  boundPlatform?: 'WEB' | 'APK' | null;
  boundExpiresAt?: string | null;
  createdAt: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  loginWithGoogle: (credential: string | GoogleAuthCredential) => Promise<UserProfile>;
  register: (fullName: string, email: string, password: string) => Promise<UserProfile>;
  completeOnboarding: (profile: AcademicProfile) => Promise<UserProfile>;
  markCommunityJoined: () => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      // Restores session via encrypted HttpOnly cookie + DPoP device signature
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
    const deviceProof = await createSignedDeviceProof();
    const data = await apiFetch<{
      user: UserProfile;
      accessToken?: string;
      refreshToken?: string;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        deviceName: navigator.userAgent.slice(0, 80),
        deviceProof,
      }),
    });
    setAuthTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  };

  const loginWithGoogle = async (credential: string | GoogleAuthCredential) => {
    const deviceProof = await createSignedDeviceProof();
    const payload = typeof credential === 'string' ? { idToken: credential } : credential;
    const data = await apiFetch<{
      user: UserProfile;
      accessToken?: string;
      refreshToken?: string;
    }>('/auth/google', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        deviceName: navigator.userAgent.slice(0, 80),
        deviceProof,
      }),
    });
    setAuthTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  };

  const register = async (fullName: string, email: string, password: string) => {
    const deviceProof = await createSignedDeviceProof();
    const data = await apiFetch<{
      user: UserProfile;
      accessToken?: string;
      refreshToken?: string;
    }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName,
        email,
        password,
        deviceName: navigator.userAgent.slice(0, 80),
        deviceProof,
      }),
    });
    setAuthTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  };

  const completeOnboarding = async (profile: AcademicProfile) => {
    const data = await apiFetch<{ user: UserProfile }>('/auth/onboarding', {
      method: 'PATCH',
      body: JSON.stringify(profile),
    });
    setUser(data.user);
    return data.user;
  };

  const markCommunityJoined = useCallback(() => {
    setUser((prev) => (prev ? { ...prev, communityJoined: true } : prev));
  }, []);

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
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        loginWithGoogle,
        register,
        completeOnboarding,
        markCommunityJoined,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
