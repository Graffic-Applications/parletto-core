import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { usersService } from "../services/users";
import { formatNotificationsPausedUntil } from "../utils/notificationPausePresets";

// setTimeout runs at once past about 24.8 days; check at least this often
const MAX_TIMER_MS = 24 * 60 * 60 * 1000;

// The signed-in user's notification pause. pausedUntil is null
// when not paused, and turns null by itself once the pause runs out.
export function useNotificationsPause() {
  const { user, setUser } = useAuth();
  const stored = user?.notifications_paused_until ?? null;
  // Bumped when the pause runs out, so the indicator goes away
  const [tick, setTick] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!stored) return;
    const wait = new Date(stored).getTime() - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(
      () => setTick((value) => value + 1),
      Math.min(wait, MAX_TIMER_MS),
    );
    return () => clearTimeout(timer);
  }, [stored, tick]);

  const pausedUntil =
    stored && new Date(stored).getTime() > Date.now() ? new Date(stored) : null;
  // Outside the notification schedule: Resume can't end it, the schedule
  // in Settings → Notifications can
  const pausedBySchedule =
    pausedUntil !== null && user?.notifications_paused_by_schedule === true;

  const save = useCallback(
    async (until: Date | null) => {
      setSaving(true);
      try {
        const response = await usersService.update({
          notifications_paused_until: until?.toISOString() ?? null,
        });
        setUser(response.user);
        toast.success(
          until ? formatNotificationsPausedUntil(until) : "Notifications resumed",
        );
      } catch (error) {
        console.error("Error updating the notification pause:", error);
        toast.error("Failed to update the setting. Please try again.");
      } finally {
        setSaving(false);
      }
    },
    [setUser],
  );

  const pause = useCallback((until: Date) => save(until), [save]);
  const resume = useCallback(() => save(null), [save]);

  return { pausedUntil, pausedBySchedule, pause, resume, saving };
}
