import {
  createContext,
  useContext,
  useCallback,
  useState,
  useEffect,
  useRef,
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
  is_active?: boolean;
}

interface AuthContextType {
  token: string | null;
  admin: AdminData | null;
  login: (token: string, remember?: boolean) => void;
  refreshSession: (token: string) => void;
  logout: (options?: { notifyServer?: boolean; reason?: string }) => Promise<void>;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);
const TOKEN_KEY = "token";
const EXPIRY_KEY = "token_expiry";
const LOGOUT_REASON_KEY = "auth_logout_reason";
const SESSION_INVALID_MESSAGE =
  "Session is no longer active. Please sign in again.";
const SESSION_REPLACED_MESSAGE =
  "This admin account signed in from another browser or device.";
const SESSION_EXPIRED_MESSAGE = "Your session expired. Please sign in again.";
const SESSION_POLL_INTERVAL_MS = 15000;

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

const getTokenExpiry = (token: string) => {
  const decoded = jwtDecode<{ exp?: number }>(token);
  return decoded.exp ? decoded.exp * 1000 : Date.now() + 8 * 60 * 60 * 1000;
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
  const tokenRef = useRef(token);
  const logoutInFlightRef = useRef(false);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const login = (newToken: string, remember = false) => {
    const expiry = getTokenExpiry(newToken);
    const store = remember ? localStorage : sessionStorage;

    clearStoredAuth();
    sessionStorage.removeItem(LOGOUT_REASON_KEY);
    store.setItem(TOKEN_KEY, newToken);
    store.setItem(EXPIRY_KEY, expiry.toString());
    setToken(newToken);
    setAdmin(jwtDecode<AdminData>(newToken));
  };

  const refreshSession = (newToken: string) => {
    const expiry = getTokenExpiry(newToken);
    const activeStore =
      localStorage.getItem(TOKEN_KEY) !== null ? localStorage : sessionStorage;

    activeStore.setItem(TOKEN_KEY, newToken);
    activeStore.setItem(EXPIRY_KEY, expiry.toString());
    setToken(newToken);
    setAdmin(jwtDecode<AdminData>(newToken));
  };

  const logout = useCallback(async (options?: {
    notifyServer?: boolean;
    reason?: string;
  }) => {
    if (logoutInFlightRef.current) {
      return;
    }

    logoutInFlightRef.current = true;
    const notifyServer = options?.notifyServer ?? true;
    const reason = options?.reason;
    const activeToken = tokenRef.current;

    try {
      if (reason) {
        sessionStorage.setItem(LOGOUT_REASON_KEY, reason);
      } else {
        sessionStorage.removeItem(LOGOUT_REASON_KEY);
      }

      if (notifyServer && activeToken) {
        try {
          await fetch(`${import.meta.env.VITE_API_URL}/api/logout`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${activeToken}`,
            },
          });
        } catch {
          // Local cleanup still needs to happen even if the logout request fails.
        }
      }

      clearStoredAuth();
      setToken(null);
      setAdmin(null);
      navigate("/login");
    } finally {
      logoutInFlightRef.current = false;
    }
  }, [navigate]);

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
  }, [logout]);

  useEffect(() => {
    const originalFetch = window.fetch.bind(window);

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await originalFetch(input, init);

      if ((response.status === 401 || response.status === 403) && tokenRef.current) {
        try {
          const data = await response.clone().json();
          const message =
            typeof data?.message === "string" ? data.message : undefined;

          if (
            message === SESSION_REPLACED_MESSAGE ||
            message === SESSION_EXPIRED_MESSAGE ||
            message === SESSION_INVALID_MESSAGE ||
            message === "Invalid or expired token"
          ) {
            await logout({
              notifyServer: false,
              reason: message,
            });
          }
        } catch {
          // Ignore non-JSON unauthorized responses.
        }
      }

      return response;
    };

    return () => {
      window.fetch = originalFetch;
    };
  }, [logout]);

  useEffect(() => {
    if (!token) {
      return;
    }

    const checkSessionStatus = async () => {
      if (!tokenRef.current || logoutInFlightRef.current) {
        return;
      }

      try {
        const response = await fetch(
          `${import.meta.env.VITE_API_URL}/api/session-status`,
          {
            headers: {
              Authorization: `Bearer ${tokenRef.current}`,
            },
          },
        );

        // Only an explicit rejection ends the session. A 5xx is a server or database
        // problem, which the next poll or request will settle.
        if (response.status !== 401 && response.status !== 403) {
          return;
        }

        const data = await response.json().catch(() => null);
        const message =
          typeof data?.message === "string"
            ? data.message
            : SESSION_INVALID_MESSAGE;

        await logout({
          notifyServer: false,
          reason: message,
        });
      } catch {
        // Ignore transient polling failures; request-driven checks still apply.
      }
    };

    const intervalId = window.setInterval(
      checkSessionStatus,
      SESSION_POLL_INTERVAL_MS,
    );
    checkSessionStatus();

    return () => {
      window.clearInterval(intervalId);
    };
  }, [token, logout]);

  return (
    <AuthContext.Provider
      value={{ token, admin, login, refreshSession, logout, isAuthenticated: !!token }}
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
