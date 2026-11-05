import { API_BASE_URL, isNetworkError, OFFLINE_MESSAGE, TIMEOUT_MESSAGE } from "./client";

export function getApiErrorMessage(error: any, fallback: string) {
  if (error?.response?.data?.error) {
    return error.response.data.error;
  }

  if (error?.code === "ECONNABORTED" || /timeout|timed out/i.test(error?.message ?? "")) {
    return TIMEOUT_MESSAGE;
  }

  if (isNetworkError(error) || (!error?.response && error?.request)) {
    if (__DEV__) console.warn(`[api] Cannot reach ${API_BASE_URL}`);
    return OFFLINE_MESSAGE;
  }

  return fallback;
}

/**
 * Check if an error is due to account restriction (ban/suspension/deactivation)
 */
export function isAccountRestrictedError(error: any): boolean {
  const status = error?.response?.status;
  const errorMessage = error?.response?.data?.error || "";
  
  return status === 403 && 
         (errorMessage.includes("banned") || 
          errorMessage.includes("suspended") || 
          errorMessage.includes("deactivated"));
}

/**
 * Google Sign-In errors (thrown by the native `@react-native-google-signin`
 * module, e.g. DEVELOPER_ERROR when the app's signing cert isn't registered
 * in Google Cloud Console) never have a `.response` — getApiErrorMessage
 * would silently swallow them and show a useless generic message. This
 * surfaces the real native code/message so the failure is actually
 * diagnosable instead of a dead end.
 */
export function getGoogleSignInErrorMessage(error: any, fallback: string) {
  if (error?.response) {
    // Reached our backend and it rejected the request — show its message.
    return getApiErrorMessage(error, fallback);
  }
  const code = error?.code;
  const detail = error?.message || error?.nativeErrorMessage;
  if (code || detail) {
    return `${fallback}${code ? ` (code: ${code})` : ""}${detail ? `\n${detail}` : ""}`;
  }
  return fallback;
}
