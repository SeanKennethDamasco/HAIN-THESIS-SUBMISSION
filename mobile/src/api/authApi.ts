import ApiClient from "./client";
import AsyncStorage from "@react-native-async-storage/async-storage";

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface RegisterData {
  fullName: string;
  email: string;
  password: string;
  name: string;
}

export interface User {
  user_id: string;
  email: string;
  name: string;
  username: string;
  first_name: string;
  last_name: string | null;
  display_name: string | null;
  preferred_language: string | null;
  gender: string | null;
  address: string | null;
  interests: string[] | null;
  disliked_foods: string[];
  allergens: string[];
  dietary_restrictions: string[] | null;
  bio: string | null;
  profile_image_url: string | null;
  subscription_tier: string;
  profile_completed: boolean;
  created_at: string;
  deletion_requested_at?: string | null;
}

export interface AuthResponse {
  user: User;
  token: string;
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

    // Store token
    if (response.data.token) {
      await AsyncStorage.setItem("authToken", response.data.token);
    }

    return response.data;
  },

  /**
   * Register new user
   */
  register: async (data: RegisterData): Promise<AuthResponse> => {
    const response = await ApiClient.post<AuthResponse>("/auth/signup", data);

    // Store token
    if (response.data.token) {
      await AsyncStorage.setItem("authToken", response.data.token);
    }

    return response.data;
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

  /**
   * Logout user
   */
  logout: async (): Promise<void> => {
    await AsyncStorage.removeItem("authToken");
  },
};

export default authApi;
