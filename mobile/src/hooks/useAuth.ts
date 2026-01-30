import { useEffect } from "react";
import { useAuthStore } from "../store/authStore";

/**
 * Custom hook to manage authentication state
 */
export const useAuth = () => {
  const {
    user,
    isAuthenticated,
    isLoading,
    error,
    login,
    register,
    logout,
    loadUser,
  } = useAuthStore();

  useEffect(() => {
    // Load user on mount if token exists
    loadUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    user,
    isAuthenticated,
    isLoading,
    error,
    login,
    register,
    logout,
  };
};

export default useAuth;
