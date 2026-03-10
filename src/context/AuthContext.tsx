import { createContext, useContext, useState, type ReactNode } from "react";

interface AuthContextType {
  token: string | null;
  login: (token: string) => void;
  logout: () => void;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [token, setToken] = useState<string | null>(() => {
    const storedToken = localStorage.getItem("token");
    const expiry = localStorage.getItem("token_expiry");
    if (storedToken && expiry && Date.now() < parseInt(expiry)) {
      return storedToken;
    }
    localStorage.removeItem("token");
    localStorage.removeItem("token_expiry");
    return null;
  });

  const login = (newToken: string, expiresIn: number = 3600) => {
    const expiry = Date.now() + expiresIn * 1000;
    localStorage.setItem("token", newToken);
    localStorage.setItem("token_expiry", expiry.toString());
    setToken(newToken);
  };

  const logout = () => {
    localStorage.removeItem("token");
    setToken(null);
  };

  return (
    <AuthContext.Provider
      value={{ token, login, logout, isAuthenticated: !!token }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
};
