'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { getApiBaseUrl } from './env';

export interface AuthSessionUser {
  id: string;
  email: string;
  role: string;
  permissions: string[];
  studentId?: string | null;
  studentNumber?: string | null;
  lecturerId?: string | null;
  staffNumber?: string | null;
}

interface AuthContextValue {
  user: AuthSessionUser | null;
  token: string | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<AuthSessionUser>;
  setSessionToken: (token: string) => Promise<void>;
  logout: () => void;
}

const STORAGE_KEY = 'cug_attend_jwt_v1';

const AuthContext = createContext<AuthContextValue | null>(null);

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeToken(token: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.localStorage.setItem(STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthSessionUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchMe = useCallback(async (jwt: string): Promise<AuthSessionUser | null> => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/auth/me`, {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      if (!res.ok) return null;
      return (await res.json()) as AuthSessionUser;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const saved = getStoredToken();
      if (!saved) {
        if (active) setLoading(false);
        return;
      }
      const me = await fetchMe(saved);
      if (active) {
        if (me) {
          setToken(saved);
          setUser(me);
        } else {
          storeToken(null);
        }
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchMe]);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await fetch(`${getApiBaseUrl()}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    if (!res.ok) {
      const text = await res.text();
      let msg = 'Invalid email or password';
      try {
        const parsed = JSON.parse(text) as { message?: string | string[] };
        if (Array.isArray(parsed.message)) msg = parsed.message.join(', ');
        else if (parsed.message) msg = parsed.message;
      } catch {
        if (text) msg = text;
      }
      throw new Error(msg);
    }
    const data = (await res.json()) as {
      accessToken: string;
      user: AuthSessionUser;
    };
    storeToken(data.accessToken);
    setToken(data.accessToken);
    setUser(data.user);
    return data.user;
  }, []);

  const setSessionToken = useCallback(
    async (jwt: string) => {
      storeToken(jwt);
      setToken(jwt);
      const me = await fetchMe(jwt);
      if (me) setUser(me);
    },
    [fetchMe],
  );

  const logout = useCallback(() => {
    storeToken(null);
    setToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, token, loading, login, setSessionToken, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
