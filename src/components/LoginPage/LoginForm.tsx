import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import axios from "axios";
import logo from "../../assets/hain_logo.png";
import { describeLoginError, type LoginErrorView } from "./loginUiModel";

const LOGOUT_REASON_KEY = "auth_logout_reason";
const API_URL = import.meta.env.VITE_API_URL?.replace(/\/$/, "");
// Render free instances sleep when idle; a cold start can take close to a minute.
// Short attempts with backoff detect the wake-up sooner than one long request.
const HEALTH_ATTEMPT_TIMEOUT_MS = 10000;
const HEALTH_RETRY_DELAYS_MS = [2000, 3000, 5000, 8000, 10000];
const WAKE_WINDOW_MS = 90000;
// A first check slower than this is treated as a cold start.
const WAKING_THRESHOLD_MS = 3000;

type ServerState = "checking" | "waking" | "ready" | "failed";

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      window.clearTimeout(timer);
      resolve();
    });
  });

const Spinner = ({ className = "h-4 w-4" }: { className?: string }) => (
  <svg className={`${className} animate-spin`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
    <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
    <path className="opacity-80" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
  </svg>
);

const LoginForm = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<LoginErrorView | null>(null);
  const [loading, setLoading] = useState(false);
  const [serverState, setServerState] = useState<ServerState>("checking");
  const [serverMessage, setServerMessage] = useState("");
  const [wakeSeconds, setWakeSeconds] = useState(0);
  const [rememberMe, setRememberMe] = useState(false);
  const [sessionNotice, setSessionNotice] = useState("");
  const loginRequestIdRef = useRef(0);
  const isSubmittingRef = useRef(false);
  const readinessAbortRef = useRef<AbortController | null>(null);

  const { login } = useAuth();
  const navigate = useNavigate();
  const hasError = Boolean(error);

  // Only one readiness loop runs at a time: starting a new one aborts the old
  // loop and its in-flight request, so retries cannot race each other.
  const checkServerReadiness = useCallback(async () => {
    readinessAbortRef.current?.abort();
    const controller = new AbortController();
    readinessAbortRef.current = controller;
    const { signal } = controller;

    setServerState("checking");
    setServerMessage("");
    setWakeSeconds(0);

    if (!API_URL) {
      setServerState("failed");
      setServerMessage("The dashboard is missing its server address (VITE_API_URL).");
      return;
    }

    const startedAt = Date.now();
    const wakingTimer = window.setTimeout(() => {
      if (!signal.aborted) setServerState("waking");
    }, WAKING_THRESHOLD_MS);
    const ticker = window.setInterval(() => {
      if (!signal.aborted) setWakeSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    try {
      for (let attempt = 0; !signal.aborted; attempt += 1) {
        try {
          const response = await axios.get<{ status: string }>(`${API_URL}/health`, {
            timeout: HEALTH_ATTEMPT_TIMEOUT_MS,
            signal,
          });
          if (signal.aborted) return;
          if (response.data?.status === "ok") {
            setServerState("ready");
            return;
          }
        } catch {
          if (signal.aborted) return;
        }

        // Not ready yet: treat it as a cold start and keep trying within the wake window.
        setServerState("waking");
        const elapsed = Date.now() - startedAt;
        const delay = HEALTH_RETRY_DELAYS_MS[Math.min(attempt, HEALTH_RETRY_DELAYS_MS.length - 1)];
        if (elapsed + delay >= WAKE_WINDOW_MS) {
          setServerState("failed");
          setServerMessage("The admin server did not respond after about 90 seconds.");
          return;
        }
        await wait(delay, signal);
      }
    } finally {
      window.clearTimeout(wakingTimer);
      window.clearInterval(ticker);
    }
  }, []);

  useEffect(() => () => readinessAbortRef.current?.abort(), []);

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

    setError(null);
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
        setError(describeLoginError(error));
        // No response at all usually means the server went back to sleep; re-check it.
        if (axios.isAxiosError(error) && !error.response) void checkServerReadiness();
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
                if (error) setError(null);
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
                if (error) setError(null);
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
              aria-label={showPassword ? "Hide password" : "Show password"}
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

        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-left"
          >
            <span className="material-icons mt-0.5 text-base text-red-600" aria-hidden="true">
              error
            </span>
            <div>
              <p className="text-sm font-bold text-red-700">{error.title}</p>
              <p className="mt-0.5 text-xs leading-5 text-red-600">{error.message}</p>
            </div>
          </div>
        )}

        <div>
          <button
            type="submit"
            disabled={loading || serverState !== "ready"}
            aria-disabled={loading || serverState !== "ready"}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 border border-transparent rounded-lg shadow-sm text-sm font-semibold text-white bg-[#194132] hover:bg-[#359A6F] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#194132] transition-all transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-[#194132] disabled:active:scale-100"
          >
            {loading ? "Logging in..." : serverState === "ready" ? "Log In to Dashboard" : "Waiting for server…"}
          </button>
          {/* Reserved height so state changes do not move the form. */}
          <div
            role="status"
            aria-live="polite"
            data-testid="server-status"
            data-state={serverState}
            className={`mt-3 flex min-h-8 flex-wrap items-center justify-center gap-x-2 text-center text-xs ${serverState === "failed" ? "text-red-700" : "text-slate-500"}`}
          >
            {serverState === "checking" || serverState === "waking" ? (
              <Spinner className="h-3 w-3 shrink-0 text-slate-400" />
            ) : (
              <span className={`h-2 w-2 shrink-0 rounded-full ${serverState === "ready" ? "bg-emerald-500" : "bg-red-500"}`} aria-hidden="true" />
            )}
            {serverState === "checking" && <span>Connecting to the server…</span>}
            {serverState === "waking" && <span>Waking the server, {wakeSeconds}s. This can take up to a minute.</span>}
            {serverState === "ready" && <span>Server connected</span>}
            {serverState === "failed" && <span>Server unavailable. {serverMessage}</span>}
            {serverState === "failed" && (
              <button
                type="button"
                onClick={() => void checkServerReadiness()}
                className="font-semibold text-[#194132] underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-[#194132]"
              >
                Try again
              </button>
            )}
          </div>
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
