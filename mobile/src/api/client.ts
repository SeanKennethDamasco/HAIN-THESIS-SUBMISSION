import axios from "axios";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Toggle for local development
const USE_LOCAL = true; // Set to false for production (Render)

// API URLs
// const LOCAL_URL = "http://localhost:4000"; // iOS Simulator
const LOCAL_URL = "http://10.0.2.2:4000"; // Android Emulator
// const LOCAL_URL = "http://192.168.254.105:4000"; // Physical device
// const LOCAL_URL = "http://10.0.2.2:4000"; // Android Emulator
// const LOCAL_URL = "http://192.168.254.105:4000"; // Physical device

const LOCAL_URL = "https://uncondensed-irksome-moses.ngrok-free.dev"; // ngork URL for local development

const PRODUCTION_URL = "https://hain.onrender.com";

const API_BASE_URL = USE_LOCAL ? LOCAL_URL : PRODUCTION_URL;

// Create axios instance
export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000, // 60s timeout for Render cold starts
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
