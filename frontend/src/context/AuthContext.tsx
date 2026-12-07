import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, registerSessionLostHandler, setAccessToken } from '../services/api';
import { AuthSession, UserRole } from '../types';

interface AuthContextValue {
  session: AuthSession | null;
  loading: boolean;
  setSessionFromAuth: (data: AuthSession) => void;
  updateConsentState: (accepted: boolean) => void;
  logout: () => Promise<void>;
  hasRole: (...roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);

  const setSessionFromAuth = useCallback((data: AuthSession) => {
    setAccessToken(data.accessToken);
    setSession(data);
  }, []);

  const updateConsentState = useCallback((accepted: boolean) => {
    setSession((prev) => (prev ? { ...prev, consentGiven: accepted } : prev));
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // ignore network error during logout
    } finally {
      setAccessToken(null);
      setSession(null);
    }
  }, []);

  useEffect(() => {
    registerSessionLostHandler(() => {
      setAccessToken(null);
      setSession(null);
    });

    // Attempt silent session restore from HttpOnly refresh cookie
    api
      .post<AuthSession>('/api/auth/refresh')
      .then((res) => {
        if (res.data?.accessToken) {
          setAccessToken(res.data.accessToken);
          setSession(res.data);
        }
      })
      .catch(() => {
        setAccessToken(null);
        setSession(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const hasRole = useCallback(
    (...roles: UserRole[]) => {
      return session !== null && roles.includes(session.role);
    },
    [session]
  );

  return (
    <AuthContext.Provider value={{ session, loading, setSessionFromAuth, updateConsentState, logout, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
