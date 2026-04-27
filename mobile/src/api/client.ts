import axios from "axios";
import { Platform } from "react-native";
import Constants from "expo-constants";
import {
  clearSession,
  getAccessToken,
  getRefreshToken,
  updateAccessToken,
  updateRefreshToken,
} from "./tokenStorage";

const PRODUCTION_URL = "https://hain.onrender.com";

function getExpoHost() {
  const candidates = [
    Constants.expoConfig?.hostUri,
    Constants.expoGoConfig?.debuggerHost,
    Constants.manifest2?.extra?.expoGo?.debuggerHost,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.length > 0) {
      return candidate.split(":")[0];
    }
  }

  return null;
}

function getDefaultDevBaseUrl() {
  if (Platform.OS === "android") {
    return "http://10.0.2.2:4000";
  }

  if (Platform.OS === "ios") {
    return "http://localhost:4000";
  }

  return "http://localhost:4000";
}

function resolveApiBaseUrl() {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (envUrl) return envUrl;

  if (__DEV__) {
    const expoHost = getExpoHost();
    if (expoHost) {
      return `http://${expoHost}:4000`;
    }

    return getDefaultDevBaseUrl();
  }

  return PRODUCTION_URL;
}

const API_BASE_URL = resolveApiBaseUrl();
console.log("[API] Base URL:", API_BASE_URL);

// Create axios instance
export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000, // 60s timeout for Render cold starts
  headers: {
    "Content-Type": "application/json",
  },
});

const refreshClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
  headers: {
    "Content-Type": "application/json",
  },
});

// Called when a session is forcefully cleared (refresh token expired/invalid).
// Register this via setOnSessionExpired() so the auth store can redirect to login.
let onSessionExpiredCallback: (() => void) | null = null;
export function setOnSessionExpired(cb: () => void) {
  onSessionExpiredCallback = cb;
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = await getRefreshToken();

      if (!refreshToken) {
        return null;
      }

      try {
        const response = await refreshClient.post<{
          accessToken: string;
          refreshToken: string;
        }>("/auth/refresh", { refreshToken });

        await updateAccessToken(response.data.accessToken);
        await updateRefreshToken(response.data.refreshToken);
        return response.data.accessToken;
      } catch {
        await clearSession();
        onSessionExpiredCallback?.();
        return null;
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
    if (config.headers?.["x-skip-auth"] === "true") {
      delete config.headers["x-skip-auth"];
      return config;
    }

    const token = await getAccessToken();
    if (token && config.headers) {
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

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !String(originalRequest.url || "").includes("/auth/refresh")
    ) {
      originalRequest._retry = true;
      const accessToken = await refreshAccessToken();

      if (accessToken) {
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return apiClient(originalRequest);
      }
    }

    if (error.response?.status === 401) {
      await clearSession();
      onSessionExpiredCallback?.();
    }

    return Promise.reject(error);
  },
);

export default apiClient;
