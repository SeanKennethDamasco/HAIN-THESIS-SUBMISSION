import { create } from "zustand";
import {
  authApi,
  User,
  LoginCredentials,
  RegisterData,
  CompleteProfileData,
} from "../api/authApi";
import ApiClient from "../api/client";
import { getApiErrorMessage } from "../api/errorMessage";

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  profileCompleted: boolean;
  showOnboardingSuccess: boolean;
  verificationExpiresAt: string | null;
  pendingSignupToken: string | null;
  pendingVerificationEmail: string | null;
  accountReactivated: boolean;

  // Actions
  login: (credentials: LoginCredentials) => Promise<void>;
  loginWithGoogle: (idToken: string) => Promise<{ isNewUser: boolean }>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
  loadUser: () => Promise<void>;
  completeProfile: (data: CompleteProfileData) => Promise<void>;
  updateProfile: (data: CompleteProfileData) => Promise<void>;
  verifyEmail: (code: string) => Promise<string>;
  resendVerification: () => Promise<string>;
  deleteAccount: (password: string, reason?: string, feedback?: string) => Promise<void>;
  cancelDeletion: () => Promise<void>;
  clearError: () => void;
  clearOnboardingSuccess: () => void;
  clearAccountReactivated: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,
  error: null,
  profileCompleted: false,
  showOnboardingSuccess: false,
  verificationExpiresAt: null,
  pendingSignupToken: null,
  pendingVerificationEmail: null,
  accountReactivated: false,

  login: async (credentials) => {
    set({ isLoading: true, error: null });
    try {
      const response = await authApi.login(credentials);
      set({
        user: response.user,
        isAuthenticated: true,
        profileCompleted: response.user.profile_completed ?? false,
        showOnboardingSuccess: false,
        verificationExpiresAt: response.verificationExpiresAt ?? null,
        accountReactivated: response.accountReactivated ?? false,
        isLoading: false,
      });
    } catch (error: any) {
      set({
        error: getApiErrorMessage(error, "Login failed"),
        isLoading: false,
      });
      throw error;
    }
  },

  loginWithGoogle: async (idToken) => {
    set({ isLoading: true, error: null });
    try {
      const response = await authApi.googleSignIn(idToken);
      set({
        user: response.user,
        isAuthenticated: true,
        profileCompleted: response.user.profile_completed ?? false,
        showOnboardingSuccess: false,
        accountReactivated: response.accountReactivated ?? false,
        isLoading: false,
      });
      return { isNewUser: response.isNewUser ?? false };
    } catch (error: any) {
      set({
        error: getApiErrorMessage(error, "Google sign-in failed"),
        isLoading: false,
      });
      throw error;
    }
  },

  register: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const response = await authApi.register(data);
      set({
        user: null,
        isAuthenticated: false,
        profileCompleted: false,
        showOnboardingSuccess: false,
        verificationExpiresAt: response.verificationExpiresAt ?? null,
        pendingSignupToken: response.pendingSignupToken,
        pendingVerificationEmail: response.email,
        isLoading: false,
      });
    } catch (error: any) {
      set({
        error: getApiErrorMessage(error, "Registration failed"),
        isLoading: false,
      });
      throw error;
    }
  },

  logout: async () => {
    set({ isLoading: true });
    try {
      await authApi.logout();
      set({
        user: null,
        isAuthenticated: false,
        profileCompleted: false,
        showOnboardingSuccess: false,
        verificationExpiresAt: null,
        pendingSignupToken: null,
        pendingVerificationEmail: null,
        isLoading: false,
      });
    } catch (error) {
      console.error("Logout error:", error);
      set({
        user: null,
        isAuthenticated: false,
        profileCompleted: false,
        showOnboardingSuccess: false,
        verificationExpiresAt: null,
        pendingSignupToken: null,
        pendingVerificationEmail: null,
        isLoading: false,
      });
    }
  },

  loadUser: async () => {
    set({ isLoading: true });
    try {
      const restored = await authApi.restoreSession();
      if (!restored) {
        set({
          user: null,
          isAuthenticated: false,
          profileCompleted: false,
          showOnboardingSuccess: false,
          verificationExpiresAt: null,
          pendingSignupToken: null,
          pendingVerificationEmail: null,
          isLoading: false,
        });
        return;
      }

      const data = await authApi.me();
      set({
        user: data.user,
        isAuthenticated: true,
        profileCompleted: data.user.profile_completed ?? false,
        showOnboardingSuccess: false,
        verificationExpiresAt: null,
        pendingSignupToken: null,
        pendingVerificationEmail: null,
        isLoading: false,
      });
    } catch {
      set({
        user: null,
        isAuthenticated: false,
        profileCompleted: false,
        showOnboardingSuccess: false,
        verificationExpiresAt: null,
        pendingSignupToken: null,
        pendingVerificationEmail: null,
        isLoading: false,
      });
    }
  },

  completeProfile: async (data) => {
    set({ isLoading: true, error: null });
    try {
      await authApi.completeProfile(data);
      const me = await authApi.me();
      set({
        user: me.user,
        profileCompleted: true,
        showOnboardingSuccess: true,
        isLoading: false,
      });
    } catch (error: any) {
      set({
        error: getApiErrorMessage(error, "Failed to complete profile"),
        isLoading: false,
      });
      throw error;
    }
  },

  updateProfile: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const response = await authApi.updateProfile(data);
      set({
        user: response.user,
        isLoading: false,
      });
    } catch (error: any) {
      set({
        error: getApiErrorMessage(error, "Failed to update profile"),
        isLoading: false,
      });
      throw error;
    }
  },

  deleteAccount: async (password, reason, feedback) => {
    set({ isLoading: true, error: null });
    try {
      await ApiClient.delete("/auth/account", { data: { password, reason, feedback } });
      const data = await authApi.me();
      set({
        user: data.user,
        isAuthenticated: true,
        profileCompleted: data.user.profile_completed ?? false,
        isLoading: false,
      });
    } catch (error: any) {
      set({ error: getApiErrorMessage(error, "Failed to delete account"), isLoading: false });
      throw error;
    }
  },

  verifyEmail: async (code) => {
    set({ isLoading: true, error: null });
    try {
      const pendingSignupToken = get().pendingSignupToken;
      const response = pendingSignupToken
        ? await authApi.verifyPendingSignupEmail(code, pendingSignupToken)
        : await authApi.verifyEmail(code);
      const message = response.message || "Email verified successfully.";
      set({
        user: response.user,
        isAuthenticated: true,
        profileCompleted: response.user.profile_completed ?? false,
        showOnboardingSuccess: false,
        verificationExpiresAt: null,
        pendingSignupToken: null,
        pendingVerificationEmail: null,
        isLoading: false,
      });
      return message;
    } catch (error: any) {
      set({
        error: getApiErrorMessage(error, "Failed to verify email"),
        isLoading: false,
      });
      throw error;
    }
  },

  resendVerification: async () => {
    set({ isLoading: true, error: null });
    try {
      const pendingSignupToken = get().pendingSignupToken;
      if (pendingSignupToken) {
        const response = await authApi.resendPendingSignupVerification(pendingSignupToken);
        set({
          isLoading: false,
          verificationExpiresAt: response.verificationExpiresAt ?? null,
          pendingSignupToken: response.pendingSignupToken,
          pendingVerificationEmail: response.email,
        });
        return response.message;
      }

      const response = await authApi.resendVerification();
      set({
        isLoading: false,
        verificationExpiresAt: response.verificationExpiresAt ?? null,
        pendingSignupToken: null,
        pendingVerificationEmail: get().pendingVerificationEmail,
      });
      return response.message;
    } catch (error: any) {
      set({
        error: getApiErrorMessage(error, "Failed to resend verification"),
        isLoading: false,
      });
      throw error;
    }
  },

  cancelDeletion: async () => {
    set({ isLoading: true, error: null });
    try {
      await ApiClient.post("/auth/cancel-deletion");
      const data = await authApi.me();
      set({
        user: data.user,
        isAuthenticated: true,
        profileCompleted: data.user.profile_completed ?? false,
        showOnboardingSuccess: false,
        pendingSignupToken: null,
        pendingVerificationEmail: null,
        isLoading: false,
      });
    } catch (error: any) {
      set({ error: getApiErrorMessage(error, "Failed to cancel deletion"), isLoading: false });
      throw error;
    }
  },

  clearError: () => set({ error: null }),
  clearOnboardingSuccess: () => set({ showOnboardingSuccess: false }),
  clearAccountReactivated: () => set({ accountReactivated: false }),
}));
