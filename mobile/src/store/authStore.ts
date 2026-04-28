import { create } from "zustand";
import {
  authApi,
  User,
  LoginCredentials,
  RegisterData,
  CompleteProfileData,
} from "../api/authApi";
import ApiClient, { API_BASE_URL } from "../api/client";

function getApiErrorMessage(error: any, fallback: string) {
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

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  profileCompleted: boolean;
  verificationDebugCode: string | null;

  // Actions
  login: (credentials: LoginCredentials) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
  loadUser: () => Promise<void>;
  completeProfile: (data: CompleteProfileData) => Promise<void>;
  updateProfile: (data: CompleteProfileData) => Promise<void>;
  verifyEmail: (code: string) => Promise<string>;
  resendVerification: () => Promise<string>;
  deleteAccount: (reason?: string, feedback?: string) => Promise<void>;
  cancelDeletion: () => Promise<void>;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,
  error: null,
  profileCompleted: false,
  verificationDebugCode: null,

  login: async (credentials) => {
    set({ isLoading: true, error: null });
    try {
      const response = await authApi.login(credentials);
      set({
        user: response.user,
        isAuthenticated: true,
        profileCompleted: response.user.profile_completed ?? false,
        verificationDebugCode: response.debug?.code ?? null,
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

  register: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const response = await authApi.register(data);
      set({
        user: response.user,
        isAuthenticated: true,
        profileCompleted: response.user.profile_completed ?? false,
        verificationDebugCode: response.debug?.code ?? null,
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
        verificationDebugCode: null,
        isLoading: false,
      });
    } catch (error) {
      console.error("Logout error:", error);
      set({
        user: null,
        isAuthenticated: false,
        profileCompleted: false,
        verificationDebugCode: null,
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
          verificationDebugCode: null,
          isLoading: false,
        });
        return;
      }

      const data = await authApi.me();
      set({
        user: data.user,
        isAuthenticated: true,
        profileCompleted: data.user.profile_completed ?? false,
        verificationDebugCode: null,
        isLoading: false,
      });
    } catch {
      set({
        user: null,
        isAuthenticated: false,
        profileCompleted: false,
        verificationDebugCode: null,
        isLoading: false,
      });
    }
  },

  completeProfile: async (data) => {
    set({ isLoading: true, error: null });
    try {
      await authApi.completeProfile(data);
      set({
        profileCompleted: true,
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

  deleteAccount: async (reason?: string, feedback?: string) => {
    set({ isLoading: true, error: null });
    try {
      await ApiClient.delete("/auth/account", { data: { reason, feedback } });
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
      const response = await authApi.verifyEmail(code);
      set({
        user: response.user,
        isAuthenticated: true,
        profileCompleted: response.user.profile_completed ?? false,
        verificationDebugCode: null,
        isLoading: false,
      });
      return response.message;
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
      const response = await authApi.resendVerification();
      set({ isLoading: false });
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
        isLoading: false,
      });
    } catch (error: any) {
      set({ error: getApiErrorMessage(error, "Failed to cancel deletion"), isLoading: false });
      throw error;
    }
  },

  clearError: () => set({ error: null }),
}));
