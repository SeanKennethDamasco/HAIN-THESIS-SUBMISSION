import ApiClient from "./client";
import {
  clearSession,
  getAccessToken,
  getRefreshToken,
  persistSession,
  shouldRememberSession,
} from "./tokenStorage";

export interface LoginCredentials {
  email: string;
  password: string;
  rememberMe?: boolean;
}

export interface RegisterData {
  email: string;
  password: string;
  /** YYYY-MM-DD — required by the server; must be 18+. */
  dateOfBirth?: string;
}

export interface User {
  user_id: string;
  email: string;
  name?: string;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  display_name: string | null;
  preferred_language: string | null;
  gender: string | null;
  /** YYYY-MM-DD, collected at Create Account (null for Google sign-ups until setup). */
  date_of_birth?: string | null;
  address: string | null;
  interests: string[] | null;
  disliked_foods: string[];
  /** Settings → Privacy → Share Anonymous Analytics (on unless turned off). */
  share_analytics?: boolean;
  allergens: string[];
  dietary_restrictions: string[] | null;
  bio: string | null;
  profile_image_url: string | null;
  cover_image_url?: string | null;
  subscription_tier: string;
  /** When the paid plan ends; null for free (or a plan with no end date). */
  subscription_expires_at?: string | null;
  profile_completed: boolean;
  created_at: string;
  is_verified?: boolean;
  email_verified_at?: string | null;
  deletion_requested_at?: string | null;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
  message?: string;
  verificationExpiresAt?: string;
  accountReactivated?: boolean;
  /** Only meaningful on the /auth/google response — true when this call
   * just created the account, false when it found (and logged into) one
   * that already existed. */
  isNewUser?: boolean;
}

export interface VerificationMessageResponse {
  message: string;
  verificationExpiresAt?: string;
}

export interface PendingSignupResponse {
  message: string;
  verificationExpiresAt?: string;
  pendingSignupToken: string;
  email: string;
}

export interface CompleteProfileData {
  preferredLanguage?: string;
  dateOfBirth?: string;
  address?: string;
  gender?: string;
  interests?: string[];
  foodPreferences?: string[];
  dislikedFoods?: string[];
  allergens?: string[];
  displayName?: string;
  bio?: string;
  profileImageUrl?: string;
  coverImageUrl?: string;
  dietaryRestrictions?: string[];
}

export const authApi = {
  /**
   * Login user
   */
  login: async (credentials: LoginCredentials): Promise<AuthResponse> => {
    const response = await ApiClient.post<AuthResponse>(
      "/auth/login",
      credentials,
    );

    // Stay signed in until the user logs out (closing the app no longer
    // signs them out). "Remember me" only keeps the email on the login form.
    await persistSession(response.data.accessToken, response.data.refreshToken, true);

    return response.data;
  },

  /**
   * Sign in (or sign up, transparently) with a verified Google ID token.
   */
  googleSignIn: async (idToken: string): Promise<AuthResponse> => {
    const response = await ApiClient.post<AuthResponse>("/auth/google", { idToken });

    await persistSession(response.data.accessToken, response.data.refreshToken, true);

    return response.data;
  },

  /**
   * Reports whether a Google ID token is already linked to a HAIN account —
   * no session is created either way. Lets the Sign Up screen catch
   * "already registered" before committing to a login.
   */
  checkGoogleAccount: async (idToken: string): Promise<{ exists: boolean }> => {
    const response = await ApiClient.post<{ exists: boolean }>("/auth/google/check", { idToken });
    return response.data;
  },

  /**
   * Register new user
   */
  register: async (data: RegisterData): Promise<PendingSignupResponse> => {
    const response = await ApiClient.post<PendingSignupResponse>("/auth/signup", data);
    return response.data;
  },

  refreshSession: async (): Promise<{ accessToken: string; refreshToken: string }> => {
    const refreshToken = await getRefreshToken();

    if (!refreshToken) {
      throw new Error("No refresh token available.");
    }

    const response = await ApiClient.post<{ accessToken: string; refreshToken: string }>(
      "/auth/refresh",
      { refreshToken },
      {
        headers: {
          "x-skip-auth": "true",
        },
      },
    );

    await persistSession(
      response.data.accessToken,
      response.data.refreshToken,
      await shouldRememberSession(),
    );

    return response.data;
  },

  restoreSession: async (): Promise<boolean> => {
    const accessToken = await getAccessToken();
    if (accessToken) {
      return true;
    }

    const refreshToken = await getRefreshToken();
    if (!refreshToken) {
      return false;
    }

    await authApi.refreshSession();
    return true;
  },

  /**
   * Get current user profile
   */
  me: async (): Promise<{ user: User }> => {
    const response = await ApiClient.get<{ user: User }>("/auth/me");
    return response.data;
  },

  /**
   * Complete profile setup
   */
  completeProfile: async (
    data: CompleteProfileData,
  ): Promise<{ message: string; profile_completed: boolean }> => {
    const response = await ApiClient.post<{
      message: string;
      profile_completed: boolean;
    }>("/auth/complete-profile", data);
    return response.data;
  },

  /**
   * Change password
   */
  changePassword: async (currentPassword: string, newPassword: string): Promise<void> => {
    await ApiClient.patch("/auth/change-password", { currentPassword, newPassword });
  },

  /** Settings → Privacy. Turning analytics off doesn't change any feature. */
  updatePrivacy: async (shareAnalytics: boolean): Promise<{ shareAnalytics: boolean }> => {
    const response = await ApiClient.patch<{ shareAnalytics: boolean }>("/auth/privacy", { shareAnalytics });
    return response.data;
  },

  /**
   * Update user profile (reuses complete-profile endpoint with COALESCE logic)
   */
  updateProfile: async (
    data: CompleteProfileData,
  ): Promise<{ user: User }> => {
    await ApiClient.post("/auth/complete-profile", data);
    // Re-fetch fresh user data after update
    const me = await ApiClient.get<{ user: User }>("/auth/me");
    return me.data;
  },

  verifyEmail: async (code: string): Promise<{ message: string; user: User }> => {
    const response = await ApiClient.post<{ message: string; user: User }>(
      "/auth/verify-email",
      { code },
    );
    return response.data;
  },

  verifyPendingSignupEmail: async (
    code: string,
    pendingSignupToken: string,
  ): Promise<AuthResponse> => {
    const response = await ApiClient.post<AuthResponse>(
      "/auth/verify-signup-email",
      { code, pendingSignupToken },
      {
        headers: {
          "x-skip-auth": "true",
        },
      },
    );

    await persistSession(response.data.accessToken, response.data.refreshToken, true);
    return response.data;
  },

  resendVerification: async (): Promise<VerificationMessageResponse> => {
    const response = await ApiClient.post<VerificationMessageResponse>("/auth/resend-verification");
    return response.data;
  },

  resendPendingSignupVerification: async (
    pendingSignupToken: string,
  ): Promise<PendingSignupResponse> => {
    const response = await ApiClient.post<PendingSignupResponse>(
      "/auth/resend-signup-verification",
      { pendingSignupToken },
      {
        headers: {
          "x-skip-auth": "true",
        },
      },
    );
    return response.data;
  },

  forgotPassword: async (email: string): Promise<{ message: string }> => {
    const response = await ApiClient.post<{ message: string }>("/auth/forgot-password", { email });
    return response.data;
  },

  resetPassword: async (email: string, code: string, newPassword: string): Promise<{ message: string }> => {
    const response = await ApiClient.post<{ message: string }>("/auth/reset-password", {
      email,
      code,
      newPassword,
    });
    return response.data;
  },

  /**
   * Get the current user's subscription tier, limits, and live usage counts.
   */
  getLimits: async (): Promise<{
    tier: string;
    limits: Record<string, number | null>;
    usage: Record<string, number>;
  }> => {
    const response = await ApiClient.get("/auth/limits");
    return response.data;
  },

  /**
   * Logout user
   */
  logout: async (): Promise<void> => {
    try {
      const refreshToken = await getRefreshToken();
      if (refreshToken) {
        await ApiClient.post(
          "/auth/logout",
          { refreshToken },
          {
            headers: {
              "x-skip-auth": "true",
            },
          },
        );
      }
    } finally {
      await clearSession();
    }
  },
};

export default authApi;
