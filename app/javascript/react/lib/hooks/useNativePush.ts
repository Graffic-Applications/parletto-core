import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  onNativeNotificationTap,
  refreshNativePush,
  setNativeBadge,
} from "../utils/nativePush";

/**
 * Inside the iOS or Android app: registers this device's push token again
 * for the signed-in user if they opted in here, opens the channel or thread
 * of a tapped notification, and keeps the app icon's badge at the unread
 * total. Does nothing in a browser.
 */
export function useNativePush(userId: number | undefined, unreadTotal: number): void {
  const navigate = useNavigate();

  useEffect(() => {
    if (userId) refreshNativePush(userId);
  }, [userId]);

  useEffect(() => onNativeNotificationTap((path) => navigate(path)), [navigate]);

  useEffect(() => {
    setNativeBadge(unreadTotal);
  }, [unreadTotal]);
}
