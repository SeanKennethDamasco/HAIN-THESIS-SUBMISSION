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

async function refreshAccessToken(): Promise<string | null> {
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
        await clearSession();
        throw error;
      } finally {
        refreshPromise = null;
      }
    })();
  }

  return refreshPromise;
}

// Request interceptor to add auth token
apiClient.interceptors.request.use(
  async (config) => {
    const skipAuth = config.headers?.["x-skip-auth"] === "true";
    if (skipAuth) {
      return config;
    }

    const token = await getAccessToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

// Response interceptor for error handling
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const skipAuth = originalRequest?.headers?.["x-skip-auth"] === "true";
    const isRefreshCall = originalRequest?.url?.includes("/auth/refresh");

    if (status === 401 && originalRequest && !originalRequest._retry && !skipAuth && !isRefreshCall) {
      originalRequest._retry = true;

      try {
        const nextAccessToken = await refreshAccessToken();
        if (!nextAccessToken) {
          await clearSession();
          onSessionExpiredCallback?.();
          return Promise.reject(error);
        }

        originalRequest.headers.Authorization = `Bearer ${nextAccessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        await clearSession();
        onSessionExpiredCallback?.();
        return Promise.reject(refreshError);
      }
    }

    if (error.response?.status === 401) {
      await clearSession();
      onSessionExpiredCallback?.();
    }
    return Promise.reject(error);
  },
);

export { API_BASE_URL };
export default apiClient;
