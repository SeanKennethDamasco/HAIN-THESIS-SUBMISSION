import { API_BASE_URL } from "./client";

export function getApiErrorMessage(error: any, fallback: string) {
  if (error.response?.data?.error) {
    return error.response.data.error;
  }

  if (error.code === "ECONNABORTED") {
    return "Server request timed out. Check if the API is running.";
  }

  if (error.message === "Network Error") {
    return `Cannot reach the API server at ${API_BASE_URL}. Verify the backend is running and the device can access that address.`;
  }

  return fallback;
}
