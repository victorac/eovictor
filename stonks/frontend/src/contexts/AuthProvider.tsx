import { useCallback, useEffect, useState, type ReactNode } from "react";
import api from "../api/client";
import { AuthContext } from "./authContext";

interface UserInfo {
  is_admin: boolean;
  email: string;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);

  const applyUser = (user: UserInfo) => {
    setIsAuthenticated(true);
    setIsAdmin(user.is_admin);
    setEmail(user.email);
  };

  const clearUser = () => {
    setIsAuthenticated(false);
    setIsAdmin(false);
    setEmail("");
  };

  // On mount: check for an existing session
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<UserInfo>("/auth/me");
        if (!cancelled) applyUser(data);
      } catch {
        if (!cancelled) clearUser();
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await api.post<UserInfo>("/auth/token", { email, password });
    applyUser(data);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      clearUser();
    }
  }, []);

  return (
    <AuthContext.Provider value={{ isAuthenticated, isAdmin, email, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
