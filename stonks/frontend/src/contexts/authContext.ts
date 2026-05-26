import { createContext } from "react";

export interface AuthContextValue {
  isAuthenticated: boolean;
  isAdmin: boolean;
  email: string;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
