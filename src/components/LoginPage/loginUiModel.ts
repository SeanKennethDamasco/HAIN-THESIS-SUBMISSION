export type LoginErrorView = { title: string; message: string };

type LoginFailure = { isAxiosError?: boolean; code?: string; message?: string; response?: { status?: number; data?: { message?: unknown } } };

const serverMessage = (error: LoginFailure) => {
  const message = error.response?.data?.message;
  return typeof message === "string" && message.trim() ? message : null;
};

/** Credential and account messages come from the server; server faults never expose their details. */
export const describeLoginError = (error: unknown): LoginErrorView => {
  const failure = (error ?? {}) as LoginFailure;
  if (failure.message === "Missing VITE_API_URL") {
    return { title: "Dashboard configuration problem", message: "The dashboard is missing its server address. Contact the system administrator." };
  }
  if (!failure.isAxiosError) return { title: "Login failed", message: "Unable to log in. Please try again." };
  const status = failure.response?.status;
  if (status === 401) return { title: "Login failed", message: serverMessage(failure) ?? "Invalid email or password." };
  if (status === 403) return { title: "Access denied", message: serverMessage(failure) ?? "This account cannot sign in to the Admin Dashboard." };
  if (status === 429) return { title: "Too many attempts", message: serverMessage(failure) ?? "Please wait a moment before trying again." };
  if (failure.code === "ECONNABORTED") return { title: "Server timed out", message: "The server took too long to respond. Please try again." };
  if (!failure.response) return { title: "Cannot reach the server", message: "Check your connection, then try again." };
  if (status !== undefined && status >= 500) return { title: "Server problem", message: "The server could not complete the login. Please try again later." };
  return { title: "Login failed", message: serverMessage(failure) ?? "Unable to log in. Please try again." };
};
