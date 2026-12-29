import { useAuth } from "../../contexts/AuthContext";

// The current user and setUser; nothing outside an AuthProvider (a
// component test)
export const useOptionalAuth = () => {
  try {
    return useAuth();
  } catch {
    return undefined;
  }
};
