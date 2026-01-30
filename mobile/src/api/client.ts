import axios from "axios";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Tunnel URL for remote access (localtunnel)
const API_BASE_URL = "http://192.168.254.105:4000";

// Create axios instance
export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    "Content-Type": "application/json",
  },
});

// Request interceptor to add auth token
apiClient.interceptors.request.use(
  async (config) => {
    const token = await AsyncStorage.getItem("authToken");
    if (token) {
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
    if (error.response?.status === 401) {
      // Handle unauthorized - clear token and redirect to login
      await AsyncStorage.removeItem("authToken");
      // You can emit an event or use a store action here
    }
    return Promise.reject(error);
  },
);

export default apiClient;
