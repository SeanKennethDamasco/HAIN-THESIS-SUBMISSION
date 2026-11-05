import axios from "axios";
import Constants from "expo-constants";
import {
  clearSession,
  getAccessToken,
  getRefreshToken,
  shouldRememberSession,
  updateAccessToken,
  updateRefreshToken,
} from "./tokenStorage";
import { useUIStore } from "../store/uiStore";

export const OFFLINE_MESSAGE = "Can't connect right now. Check your internet connection and try again.";
export const TIMEOUT_MESSAGE = "Your connection is slow and the request timed out. Please try again.";

// Native wording for "never reached the server". Expo's fetch on Android
// fails with e.g. "fetch failed: java.net.UnknownHostException: Unable to
// resolve host …", which axios doesn't turn into its own "Network Error".
const NETWORK_FAILURE_PATTERN =
  /network|timeout|timed out|fetch failed|load failed|unable to resolve host|unknownhost|hostname|offline|failed to connect|could not connect|connection (refused|reset|abort|closed|lost)|socket|ssl|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN/i;
// Axios errors raised before sending (bad config) — not connection problems.
const NON_NETWORK_AXIOS_CODES = new Set([
  "ERR_CANCELED", "ERR_BAD_OPTION", "ERR_BAD_OPTION_VALUE", "ERR_INVALID_URL", "ERR_NOT_SUPPORT", "ERR_DEPRECATED",
]);

/** True for failures where the server never answered (offline, DNS, timeout). */
export function isNetworkError(error: any): boolean {
  if (!error || error.response || error.code === "ERR_CANCELED") return false;
  if (["ECONNABORTED", "ERR_NETWORK", "ETIMEDOUT"].includes(error.code) || error.name === "AbortError") return true;
  if (NETWORK_FAILURE_PATTERN.test(`${error.message ?? ""} ${error.cause?.message ?? ""}`)) return true;
  // An axios request that got no response at all.
  return error.isAxiosError === true && !NON_NETWORK_AXIOS_CODES.has(error.code);
}

function isTimeoutError(error: any): boolean {
  return error?.code === "ECONNABORTED" || error?.code === "ETIMEDOUT" || /timeout|timed out/i.test(error?.message ?? "");
}

// A request still pending after this long shows the "slow connection" banner.
const SLOW_REQUEST_MS = 10000;
// AI generation endpoints routinely take longer than that — never "slow".
const LONG_RUNNING_URLS = [/^\/ino\//, /^\/ai\//, /^\/meal-plan\/generate/, /^\/meals\/suggest/, /^\/recipe-draft/];

const PRODUCTION_URL = "https://hain.onrender.com";
const DEV_PORT = "4000";
const CONFIGURED_API_URL = process.env.EXPO_PUBLIC_API_URL?.trim();

function isLocalDevelopmentUrl(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "10.0.2.2" ||
      /^192\.168\./.test(hostname) ||
      /^10\./.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)
    );
  } catch {
    return false;
  }
}

function getExpoHostApiUrl(): string | null {
  const hostUri =
    Constants.expoConfig?.hostUri ||
    Constants.manifest2?.extra?.expoGo?.debuggerHost ||
    null;

  if (!hostUri) {
    return null;
  }

  const host = hostUri.split(":")[0]?.trim();
  if (!host || host === "localhost" || host === "127.0.0.1") {
    // Metro reached via adb reverse (emulators/USB devices) reports the
    // dev-server host as localhost, which only forwards Metro's port, not
    // the API port — so it can't be used to derive the API URL.
    return null;
  }

  return `http://${host}:${DEV_PORT}`;
}

const DEV_API_URL = __DEV__ ? getExpoHostApiUrl() : null;
const SHOULD_PREFER_EXPO_HOST =
  __DEV__ &&
  Boolean(DEV_API_URL) &&
  Boolean(CONFIGURED_API_URL) &&
  isLocalDevelopmentUrl(CONFIGURED_API_URL) &&
  CONFIGURED_API_URL !== DEV_API_URL;
const API_BASE_URL = SHOULD_PREFER_EXPO_HOST
  ? DEV_API_URL!
  : CONFIGURED_API_URL || DEV_API_URL || PRODUCTION_URL;

if (!CONFIGURED_API_URL) {
  console.warn(
    `[apiClient] EXPO_PUBLIC_API_URL is not set. Using ${API_BASE_URL}.`,
  );
} else if (SHOULD_PREFER_EXPO_HOST) {
  console.warn(
    `[apiClient] Ignoring stale EXPO_PUBLIC_API_URL ${CONFIGURED_API_URL} and using Expo host ${API_BASE_URL}.`,
  );
}

// Create axios instance
// Use fetch adapter — React Native's new architecture (newArchEnabled) has known
// issues with XMLHttpRequest (Axios default). The fetch adapter fixes both
// plain JSON requests and FormData/multipart uploads (no boundary stripping).
export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000, // 60s timeout for Render cold starts
  adapter: "fetch",
  headers: {
    "Content-Type": "application/json",
  },
});

let refreshPromise: Promise<string | null> | null = null;
let onSessionExpiredCallback: (() => void) | null = null;

export function setSessionExpiredCallback(cb: () => void) {
  onSessionExpiredCallback = cb;
}

/**
 * True only when the server rejected the refresh token itself (logged out,
 * password reset, or expired). Anything else — offline, timeout, Render cold
 * start 5xx — leaves the session alone; it will work on the next try.
 */
function isSessionRejected(error: any): boolean {
  const status = error?.response?.status;
  const errorMessage = error?.response?.data?.error || "";
  
  // Reject session on 401 (token invalid/expired) OR 403 (account banned/suspended/deactivated)
  return status === 401 || 
         (status === 403 && (errorMessage.includes("banned") || errorMessage.includes("suspended") || errorMessage.includes("deactivated")));
}

export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) {
        return null;
      }

      try {
        const response = await axios.post<{
          accessToken: string;
          refreshToken: string;
        }>(
          `${API_BASE_URL}/auth/refresh`,
          { refreshToken },
          {
            timeout: 60000,
            headers: {
              "Content-Type": "application/json",
              "x-skip-auth": "true",
            },
          },
        );

        // Hydrate the in-memory remember-me flag from storage first, since
        // updateAccessToken/updateRefreshToken read it synchronously to
        // decide whether the refreshed tokens should be written to disk.
        await shouldRememberSession();
        await Promise.all([
          updateAccessToken(response.data.accessToken),
          updateRefreshToken(response.data.refreshToken),
        ]);

        return response.data.accessToken;
      } catch (error) {
        // Only a real rejection from the server ends the session. A dropped
        // connection or a server error must not sign the user out — the
        // refresh token is still valid and will work on the next try.
        if (isSessionRejected(error)) {
          await clearSession();
          onSessionExpiredCallback?.();
        }
        throw error;
      } finally {
        refreshPromise = null;
      }
    })();
  }

  return refreshPromise;
}

function trackSlowRequest(config: any) {
  if (config._slowTimer) return;
  // Uploads and calls that set their own (longer) timeout — AI meal
  // suggestions, etc. — are expected to take a while; don't call those slow.
  if (typeof FormData !== "undefined" && config.data instanceof FormData) return;
  if (config.timeout !== undefined && config.timeout !== apiClient.defaults.timeout) return;
  if (LONG_RUNNING_URLS.some((re) => re.test(config.url ?? ""))) return;
  config._slowTimer = setTimeout(() => {
    useUIStore.getState().setConnectionIssue("slow");
  }, SLOW_REQUEST_MS);
}

/** Clears the slow-request timer; `reachedServer` hides a stale banner. */
function settleRequest(config: any, reachedServer: boolean) {
  if (config?._slowTimer) {
    clearTimeout(config._slowTimer);
    config._slowTimer = null;
  }
  const ui = useUIStore.getState();
  if (reachedServer) {
    if (ui.connectionIssue === "slow" || ui.connectionIssue === "unreachable") {
      ui.setConnectionIssue(null);
    }
  } else {
    ui.setConnectionIssue("unreachable");
  }
}

// Request interceptor to add auth token
apiClient.interceptors.request.use(
  async (config) => {
    const skipAuth = config.headers?.["x-skip-auth"] === "true";
    if (skipAuth) {
      trackSlowRequest(config);
      return config;
    }

    const token = await getAccessToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    trackSlowRequest(config);
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

// Response interceptor for error handling
apiClient.interceptors.response.use(
  (response) => {
    settleRequest(response.config, true);
    return response;
  },
  async (error) => {
    const originalRequest = error.config;
    const networkFailure = isNetworkError(error);
    settleRequest(originalRequest, !networkFailure);
    // Screens often show `err.message` — never let them show raw native text
    // like "java.net.UnknownHostException". The original stays on
    // `originalMessage` for debugging.
    if (networkFailure) {
      error.originalMessage = error.message;
      error.message = isTimeoutError(error) ? TIMEOUT_MESSAGE : OFFLINE_MESSAGE;
      if (__DEV__) console.warn(`[api] ${originalRequest?.url ?? "request"} failed: ${error.originalMessage}`);
    }
    const status = error.response?.status;
    const skipAuth = originalRequest?.headers?.["x-skip-auth"] === "true";
    const isRefreshCall = originalRequest?.url?.includes("/auth/refresh");

    // Handle 403 Forbidden - Account banned/suspended/deactivated
    if (status === 403 && !skipAuth) {
      const errorData = error.response?.data;
      const errorMessage = errorData?.error || "";
      
      // Check if this is an account restriction error
      if (errorMessage.includes("banned") || errorMessage.includes("suspended") || errorMessage.includes("deactivated")) {
        // Force logout by clearing the session
        await clearSession();
        onSessionExpiredCallback?.();
        
        // Re-throw the error so the UI can show the specific message
        return Promise.reject(error);
      }
    }

    if (status === 401 && originalRequest && !originalRequest._retry && !skipAuth && !isRefreshCall) {
      originalRequest._retry = true;

      try {
        const nextAccessToken = await refreshAccessToken();
        if (!nextAccessToken) {
          // No refresh token stored, so there is no session to keep (e.g. a
          // wrong password on the login screen). The callback only acts if
          // the app still thinks someone is signed in.
          onSessionExpiredCallback?.();
          return Promise.reject(error);
        }

        originalRequest.headers.Authorization = `Bearer ${nextAccessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        // refreshAccessToken already ended the session if the server
        // rejected it; any other failure keeps the user signed in.
        return Promise.reject(refreshError);
      }
    }

    // A 401 on a retried request comes with a fresh token, so it is not a
    // session problem — never sign the user out for it.
    return Promise.reject(error);
  },
);

export { API_BASE_URL };
export default apiClient;
