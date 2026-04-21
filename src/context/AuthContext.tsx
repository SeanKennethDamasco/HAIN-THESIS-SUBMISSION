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
  login: (token: string, remember?: boolean) => void;
  logout: () => void;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);
const TOKEN_KEY = "token";
const EXPIRY_KEY = "token_expiry";

const getStoredAuth = () => {
  const stores = [localStorage, sessionStorage];

  for (const store of stores) {
    const storedToken = store.getItem(TOKEN_KEY);
    const expiry = store.getItem(EXPIRY_KEY);

    if (storedToken && expiry && Date.now() < parseInt(expiry)) {
      return { token: storedToken, store };
    }

    store.removeItem(TOKEN_KEY);
    store.removeItem(EXPIRY_KEY);
  }

  return { token: null, store: null };
};

const clearStoredAuth = () => {
  [localStorage, sessionStorage].forEach((store) => {
    store.removeItem(TOKEN_KEY);
    store.removeItem(EXPIRY_KEY);
  });
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [token, setToken] = useState<string | null>(() => {
    return getStoredAuth().token;
  });

  const [admin, setAdmin] = useState<AdminData | null>(() => {
    const storedToken = getStoredAuth().token;
    if (storedToken) {
      return jwtDecode<AdminData>(storedToken);
    }
    return null;
  });

  const navigate = useNavigate();

  const login = (newToken: string, remember = false) => {
    const expiry = Date.now() + 8 * 60 * 60 * 1000;
    const store = remember ? localStorage : sessionStorage;

    clearStoredAuth();
    store.setItem(TOKEN_KEY, newToken);
    store.setItem(EXPIRY_KEY, expiry.toString());
    setToken(newToken);
    setAdmin(jwtDecode<AdminData>(newToken));
  };

  const logout = () => {
    clearStoredAuth();
    setToken(null);
    setAdmin(null);
    navigate("/login");
  };

  useEffect(() => {
    const checkExpiry = () => {
      const expiry =
        localStorage.getItem(EXPIRY_KEY) || sessionStorage.getItem(EXPIRY_KEY);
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
