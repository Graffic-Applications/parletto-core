import React, { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useNotifications } from "../../contexts/NotificationsContext";
import {
  onNativeNotificationTap,
  refreshNativePush,
  setNativeBadge,
} from "../utils/nativePush";
import { setAppBadge } from "../utils/appBadge";

/**
 * Inside the iOS or Android app: registers this device's push token again
 * for the signed-in user if they opted in here, opens the channel or thread
 * of a tapped notification, and keeps the app icon's badge at the unread
 * total. In a browser, only the badge: that of Parletto installed as a web
 * app, where the browser has one (appBadge.ts), cleared at 0 and when
 * nobody is signed in.
 *
 * Taps are only listened for once someone is signed in. The shell keeps a
 * tap that came before any listener (the one that launched the app) and
 * hands it to the first.
 */
export function useNativePush(userId: number | undefined, unreadTotal: number): void {
  const navigate = useNavigate();

  useEffect(() => {
    if (userId) refreshNativePush(userId);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    return onNativeNotificationTap((path) => navigate(path));
  }, [userId, navigate]);

  useEffect(() => {
    setNativeBadge(unreadTotal);
    setAppBadge(unreadTotal);
  }, [unreadTotal]);
}

/** useNativePush for the whole app, inside the router and the providers */
export const NativePush: React.FC = () => {
  const { user } = useAuth();
  const { organizationCounts } = useNotifications();
  const unreadTotal = Object.values(organizationCounts).reduce(
    (sum, count) => sum + count,
    0
  );
  useNativePush(user?.id, user ? unreadTotal : 0);
  return null;
};
