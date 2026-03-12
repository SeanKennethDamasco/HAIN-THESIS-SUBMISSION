import {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import { jwtDecode } from "jwt-decode";

interface AdminData {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  middle_name?: string;
  role: string;
  profile_picture?: string;
  last_login?: string;
}

interface AuthContextType {
  token: string | null;
  admin: AdminData | null;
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

  const [admin, setAdmin] = useState<AdminData | null>(() => {
    const storedToken = localStorage.getItem("token");
    const expiry = localStorage.getItem("token_expiry");
    if (storedToken && expiry && Date.now() < parseInt(expiry)) {
      return jwtDecode<AdminData>(storedToken);
    }
    return null;
  });

  const navigate = useNavigate();

  const login = (newToken: string) => {
    const expiry = Date.now() + 8 * 60 * 60 * 1000;
    localStorage.setItem("token", newToken);
    localStorage.setItem("token_expiry", expiry.toString());
    setToken(newToken);
    setAdmin(jwtDecode<AdminData>(newToken));
  };

  const logout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("token_expiry");
    setToken(null);
    setAdmin(null);
    navigate("/login");
  };

  useEffect(() => {
    const checkExpiry = () => {
      const expiry = localStorage.getItem("token_expiry");
      if (expiry && Date.now() > parseInt(expiry)) {
        logout();
      }
    };

    const interval = setInterval(checkExpiry, 60 * 1000);
    checkExpiry();

    return () => clearInterval(interval);
  }, [token]);

  return (
    <AuthContext.Provider
      value={{ token, admin, login, logout, isAuthenticated: !!token }}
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
