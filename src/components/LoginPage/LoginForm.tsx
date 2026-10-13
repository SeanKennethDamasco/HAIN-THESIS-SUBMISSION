import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import axios from "axios";
import logo from "../../assets/hain_logo.png";

const LOGOUT_REASON_KEY = "auth_logout_reason";
const API_URL = import.meta.env.VITE_API_URL?.replace(/\/$/, "");
const HEALTH_CHECK_TIMEOUT_MS = 75000;

const getLoginErrorMessage = (error: unknown) => {
  if (error instanceof Error && error.message === "Missing VITE_API_URL") {
    return "Missing deployed API URL. Please set VITE_API_URL in the frontend deployment.";
  }

  if (!axios.isAxiosError(error)) {
    return "Unable to login. Please try again.";
  }

  if (error.response?.status === 401) {
    return error.response.data?.message || "Invalid email or password.";
  }

  if (error.code === "ECONNABORTED") {
    return "Login server timed out. Please try again.";
  }

  if (!error.response) {
    return "Cannot reach the login server. Please check the deployed API URL or CORS settings.";
  }

  return error.response.data?.message || "Login server error. Please try again later.";
};

const LoginForm = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [serverState, setServerState] = useState<"checking" | "ready" | "failed">("checking");
  const [rememberMe, setRememberMe] = useState(false);
  const [sessionNotice, setSessionNotice] = useState("");
  const loginRequestIdRef = useRef(0);
  const isSubmittingRef = useRef(false);

  const { login } = useAuth();
  const navigate = useNavigate();
  const hasError = Boolean(error);

  const checkServerReadiness = useCallback(async () => {
    setServerState("checking");
    try {
      if (!API_URL) throw new Error("Missing VITE_API_URL");
      const response = await axios.get<{ status: string }>(`${API_URL}/health`, {
        timeout: HEALTH_CHECK_TIMEOUT_MS,
      });
      if (response.data?.status !== "ok") throw new Error("Admin server is not ready.");
      setServerState("ready");
    } catch {
      setServerState("failed");
    }
  }, []);

  useEffect(() => {
    const notice = sessionStorage.getItem(LOGOUT_REASON_KEY);
    if (!notice) return;

    setSessionNotice(notice);
    sessionStorage.removeItem(LOGOUT_REASON_KEY);
  }, []);

  useEffect(() => {
    void checkServerReadiness();
  }, [checkServerReadiness]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmittingRef.current || serverState !== "ready") return;

    const requestId = loginRequestIdRef.current + 1;
    loginRequestIdRef.current = requestId;
    isSubmittingRef.current = true;

    setError("");
    setLoading(true);
    try {
      if (!API_URL) {
        throw new Error("Missing VITE_API_URL");
      }

      const res = await axios.post(
        `${API_URL}/api/login`,
        {
          email: email.trim(),
          password,
        },
        { timeout: 75000 },
      );
      if (loginRequestIdRef.current !== requestId) return;
      login(res.data.token, rememberMe);
      navigate("/");
    } catch (error) {
      if (loginRequestIdRef.current === requestId) {
        setError(getLoginErrorMessage(error));
      }
    } finally {
      if (loginRequestIdRef.current === requestId) {
        setLoading(false);
        isSubmittingRef.current = false;
      }
    }
  };

  return (
    <div className="p-15 flex-1 flex flex-col justify-center px-8 sm:px-12 md:px-16 lg:px-20 xl:px-24 relative">
      {loading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm">
          <style>{`
            @keyframes loginLoadingIn {
              from { opacity: 0; transform: translateY(14px) scale(0.97); }
              to   { opacity: 1; transform: translateY(0) scale(1); }
            }
          `}</style>
          <div
            role="status"
            aria-live="polite"
            className="flex flex-col items-center gap-8 rounded-2xl border border-slate-100 bg-white px-16 py-14 shadow-2xl"
            style={{ animation: "loginLoadingIn 280ms cubic-bezier(0.16, 1, 0.3, 1) both" }}
          >
            <svg
              className="h-6 w-6 animate-spin text-[#194132]"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle
                className="opacity-20"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="3"
              />
              <path
                className="opacity-80"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
              />
            </svg>
            <div className="text-center">
              <p className="text-sm font-semibold text-slate-800">Logging in</p>
              <p className="mt-3 text-xs text-slate-400">Please wait...</p>
            </div>
            <span className="sr-only">Logging in...</span>
          </div>
        </div>
      )}

      <div className="mb-10 text-center">
        <div className="mb-5 flex flex-col items-center">
          <img
            src={logo}
            alt="HAIN Logo"
            className="h-28 w-28 object-contain sm:h-32 sm:w-32"
          />
        </div>
        <div className="flex flex-col lg:items-start">
          <h1 className="text-3xl font-bold text-slate-900 mt-2">
            Welcome Back
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Enter your login credentials to continue.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {sessionNotice && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-left"
          >
            <span className="material-icons mt-0.5 text-base text-amber-600">
              info
            </span>
            <div>
              <p className="text-sm font-bold text-amber-800">Session ended</p>
              <p className="mt-0.5 text-xs leading-5 text-amber-700">
                {sessionNotice}
              </p>
            </div>
          </div>
        )}

        <div className="space-y-1">
          <label
            className="block text-sm font-medium text-slate-700"
            htmlFor="email"
          >
            Email Address
          </label>
          <div className="relative">
            <span
              className="material-icons absolute left-3 top-2.5 text-slate-400 text-lg"
              style={{ fontFamily: "Material Icons" }}
            >
              mail
            </span>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="admin@hain.ph"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError("");
              }}
              aria-invalid={hasError}
              className={`block w-full pl-10 pr-3 py-2.5 border rounded-lg focus:ring-2 text-slate-900 placeholder-slate-400 text-sm transition-shadow shadow-sm ${
                hasError
                  ? "border-red-300 bg-red-50/40 focus:border-red-500 focus:ring-red-500/20"
                  : "border-slate-300 focus:ring-[#194132]/50 focus:border-[#194132]"
              }`}
            />
          </div>
        </div>

        <div className="space-y-1">
          <label
            className="block text-sm font-medium text-slate-700"
            htmlFor="password"
          >
            Password
          </label>
          <div className="relative">
            <span
              className="material-icons absolute left-3 top-2.5 text-slate-400 text-lg"
              style={{ fontFamily: "Material Icons" }}
            >
              lock
            </span>
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError("");
              }}
              aria-invalid={hasError}
              className={`block w-full pl-10 pr-10 py-2.5 border rounded-lg focus:ring-2 text-slate-900 placeholder-slate-400 text-sm transition-shadow shadow-sm ${
                hasError
                  ? "border-red-300 bg-red-50/40 focus:border-red-500 focus:ring-red-500/20"
                  : "border-slate-300 focus:ring-[#194132]/50 focus:border-[#194132]"
              }`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 focus:outline-none"
            >
              <span
                className="material-icons text-lg"
                style={{ fontFamily: "Material Icons" }}
              >
                {showPassword ? "visibility_off" : "visibility"}
              </span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center">
            <input
              id="remember-me"
              name="remember-me"
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="h-4 w-4 text-[#194132] focus:ring-[#194132] border-slate-300 rounded cursor-pointer"
            />
            <label
              htmlFor="remember-me"
              className="ml-2 block text-sm text-slate-600 cursor-pointer select-none"
            >
              Remember me
            </label>
          </div>
          <div className="text-sm"></div>
        </div>

        {serverState === "checking" && (
          <div role="status" className="flex items-center gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-left">
            <span className="material-icons animate-spin text-base text-sky-600">progress_activity</span>
            <p className="text-sm font-medium text-sky-800">Waking HAIN server...</p>
          </div>
        )}

        {serverState === "failed" && (
          <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-left">
            <p className="text-sm font-bold text-amber-800">The login server is unavailable.</p>
            <p className="mt-0.5 text-xs leading-5 text-amber-700">Check your connection, then retry the server check.</p>
            <button
              type="button"
              onClick={() => void checkServerReadiness()}
              className="mt-2 text-sm font-semibold text-[#194132] hover:text-[#359A6F] focus:outline-none focus:underline"
            >
              Retry server check
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-left"
          >
            <span className="material-icons mt-0.5 text-base text-red-600">
              error
            </span>
            <div>
              <p className="text-sm font-bold text-red-700">Login failed</p>
              <p className="mt-0.5 text-xs leading-5 text-red-600">{error}</p>
            </div>
          </div>
        )}

        <div>
          <button
            type="submit"
            disabled={loading || serverState !== "ready"}
            className="w-full flex justify-center py-3 px-4 border border-transparent rounded-lg shadow-sm text-sm font-semibold text-white bg-[#194132] hover:bg-[#359A6F] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#194132] transition-all transform active:scale-[0.98] disabled:opacity-60"
          >
            {loading ? "Logging in..." : serverState === "checking" ? "Waking HAIN server..." : "Log In to Dashboard"}
          </button>
        </div>
      </form>

      <div className="mt-8 lg:hidden flex justify-center">
        <div className="text-xs text-slate-400 bg-slate-50 px-3 py-1 rounded-full border border-slate-100">
          Secure Admin Portal
        </div>
      </div>
    </div>
  );
};

export default LoginForm;
