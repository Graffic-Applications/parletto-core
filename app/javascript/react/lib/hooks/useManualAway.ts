import { useCallback } from "react";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { usersService } from "../services/users";
import { handleApiError } from "../utils/errorHandling";

export const AWAY_TOAST =
  "You appear away: others no longer see when you're online";
export const ACTIVE_TOAST = "Others can see when you're online";

/**
 * Set yourself as away, by hand: the user's presence_visible turned off, so
 * nobody sees them online, on any device, until they set themselves as
 * active again. /away, /active and the user menu all go through setAway.
 */
export function useManualAway() {
  const { user, setUser } = useAuth();
  const away = user?.presence_visible === false;

  // Throws when the server refuses, for the caller to report
  const setAway = useCallback(
    async (value: boolean) => {
      const response = await usersService.update({ presence_visible: !value });
      setUser(response.user);
      toast.success(value ? AWAY_TOAST : ACTIVE_TOAST);
    },
    [setUser]
  );

  const toggle = useCallback(async () => {
    try {
      await setAway(!away);
    } catch (error) {
      handleApiError(error, "Failed to update your presence. Please try again.");
    }
  }, [away, setAway]);

  return { away, setAway, toggle };
}
