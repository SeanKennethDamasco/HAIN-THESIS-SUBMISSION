import apiClient from './client';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface RegisterData {
  email: string;
  password: string;
  name: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface AuthResponse {
  user: User;
  token: string;
}

export const authApi = {
  /**
   * Login user
   */
  login: async (credentials: LoginCredentials): Promise<AuthResponse> => {
    const response = await apiClient.post<AuthResponse>('/auth/login', credentials);
    
    // Store token
    if (response.data.token) {
      await AsyncStorage.setItem('authToken', response.data.token);
    }
    
    return response.data;
  },

  /**
   * Register new user
   */
  register: async (data: RegisterData): Promise<AuthResponse> => {
    const response = await apiClient.post<AuthResponse>('/auth/register', data);
    
    // Store token
    if (response.data.token) {
      await AsyncStorage.setItem('authToken', response.data.token);
    }
    
    return response.data;
  },

  /**
   * Get current user profile
   */
  me: async (): Promise<User> => {
    const response = await apiClient.get<User>('/auth/me');
    return response.data;
  },

  /**
   * Logout user
   */
  logout: async (): Promise<void> => {
    await AsyncStorage.removeItem('authToken');
    // Optionally call backend logout endpoint
    try {
      await apiClient.post('/auth/logout');
    } catch (error) {
      // Ignore errors on logout
      console.log('Logout error:', error);
    }
  },

  /**
   * Refresh auth token
   */
  refreshToken: async (): Promise<string> => {
    const response = await apiClient.post<{ token: string }>('/auth/refresh');
    await AsyncStorage.setItem('authToken', response.data.token);
    return response.data.token;
  },
};

export default authApi;
