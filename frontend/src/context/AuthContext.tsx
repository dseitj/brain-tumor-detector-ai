import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getMe } from '../api';
import type { User } from '../types';

interface AuthCtx {
  user: User | null;
  loading: boolean;
  setToken: (token: string) => void;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>({
  user: null,
  loading: true,
  setToken: () => {},
  logout: () => {},
  refreshUser: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const u = await getMe();
      setUser(u);
    } catch {
      setUser(null);
      localStorage.removeItem('ns_token');
    }
  }, []);

  useEffect(() => {
    if (localStorage.getItem('ns_token')) {
      refreshUser().finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [refreshUser]);

  const setToken = useCallback((token: string) => {
    localStorage.setItem('ns_token', token);
    setLoading(true);
    refreshUser().finally(() => setLoading(false));
  }, [refreshUser]);

  const logout = useCallback(() => {
    localStorage.removeItem('ns_token');
    setUser(null);
  }, []);

  return (
    <Ctx.Provider value={{ user, loading, setToken, logout, refreshUser }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
