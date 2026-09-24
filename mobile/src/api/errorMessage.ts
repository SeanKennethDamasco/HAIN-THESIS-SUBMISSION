import { API_BASE_URL } from "./client";

export function getApiErrorMessage(error: any, fallback: string) {
  if (error.response?.data?.error) {
    return error.response.data.error;
  }

  if (error.code === "ECONNABORTED" || /timeout/i.test(error.message ?? "")) {
    return "Your connection is slow and the request timed out. Please try again.";
  }

  if (error.message === "Network Error" || (!error.response && error.request)) {
    if (__DEV__) console.warn(`[api] Cannot reach ${API_BASE_URL}`);
    return "Can't connect right now. Check your internet connection and try again.";
  }

  return fallback;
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
