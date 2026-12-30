import {
  createContext,
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { User } from "../types";
import { usersService } from "../lib/services/users";
import { assetAuthService } from "../lib/services/assetAuth";
import { ApiError } from "../lib/api";
import { BrowserNotifications } from "../lib/utils/browserNotifications";
import { dropLegacyDrafts } from "../lib/utils/drafts";
import {
  cacheUser,
  clearAllOrganizationCaches,
  clearOrganizationCache,
  readCachedUser,
} from "../lib/utils/organizationCache";
import { applyTheme, isThemePreference } from "../lib/utils/theme";
import { setTimeFormatPreference } from "../lib/utils/timeFormat";
import { pushRecentEmoji, RECENT_EMOJI_EVENT } from "../lib/utils/recentEmoji";
import { browserTimeZone } from "../lib/utils/localTime";
import { hasNotificationSchedule } from "../lib/utils/notificationSchedule";
import { registerOfflineShell } from "../lib/utils/offlineShell";
import {
  UNAUTHORIZED_EVENT,
  confirmSignedOut,
} from "../lib/utils/signedOut";

interface AuthContextType {
  user: User | null;
  loading: boolean;
  setUser: Dispatch<SetStateAction<User | null>>;
  refreshUser: () => Promise<void>;
  issueAssetCookie: () => Promise<void>;
}

// How often coming back to the tab reads the account again, at most
export const USER_REREAD_INTERVAL_MS = 30_000;

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// The React layout names the user the page was served for (only the id).
// What this device knew of them last time draws the app at once, with no
// "Loading..." on launch, while /users/current is asked again (PCORE-654).
const launchUser = (): User | null => {
  const id = Number(document.body.dataset.userId);
  return Number.isInteger(id) && id > 0 ? readCachedUser(id) : null;
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(launchUser);
  const [loading, setLoading] = useState(() => user === null);
  // False once the server says there is no assets CDN; then there is nothing to refresh.
  const assetCookieEnabled = useRef(true);
  const offlineShellRegistered = useRef(false);

  const issueAssetCookie = async () => {
    if (!assetCookieEnabled.current) return;
    try {
      assetCookieEnabled.current = await assetAuthService.issueAssetCookie();
    } catch (error) {
      // Not fatal; attachments will fail closed and retry later.
      console.warn("Failed to issue asset cookie:", error);
    }
  };

  const refreshUser = async () => {
    try {
      const response = await usersService.current();
      setUser(response.user);
      if (response.user) {
        // Signed in on a page served signed out (the sign-in pages go on
        // without a page load): this is when the app can start opening
        // offline (PCORE-892)
        if (
          document.body.dataset.loggedIn === "false" &&
          !offlineShellRegistered.current
        ) {
          offlineShellRegistered.current = true;
          registerOfflineShell({ signedInHere: true });
        }
        await issueAssetCookie();
      }
    } catch (error) {
      // A 401 just means nobody is logged in, which is normal on public pages.
      if (error instanceof ApiError && error.status === 401) {
        // Whatever drew the app from the cache goes, and the next page
        // must not draw it either
        clearAllOrganizationCaches();
        setUser(null);
      } else {
        // Offline or a server error says nothing about the session: a user
        // already shown (from the cache, or before a settings save) stays
        console.error("Failed to fetch current user:", error);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // The React layout marks pages served without a session, so logged-out
    // visitors (login, sign-up) skip a request that can only return 401.
    if (document.body.dataset.loggedIn === "false") {
      // Nobody is signed in: what the last person's organizations were
      // is no one's business here
      clearAllOrganizationCaches();
      setLoading(false);
      return;
    }
    refreshUser();
  }, []);

  // Browser notifications stay quiet while the user has paused them
  const notificationsPausedUntil = user?.notifications_paused_until ?? null;
  useEffect(() => {
    BrowserNotifications.setPausedUntil(notificationsPausedUntil);
  }, [notificationsPausedUntil]);

  // With a notification schedule, the server computes the pause: ask it
  // again, once, when the window ends, or when a pause runs out and the
  // window's end is next. A window is a day at most.
  const nextScheduleChange = hasNotificationSchedule(user)
    ? (user?.notification_schedule_closes_at ??
      user?.notifications_paused_until ??
      null)
    : null;
  useEffect(() => {
    if (!nextScheduleChange) return;
    const wait = new Date(nextScheduleChange).getTime() - Date.now();
    const timer = setTimeout(() => {
      usersService
        .current()
        .then((response) => setUser(response.user))
        .catch((error) =>
          console.warn("Failed to refresh the notification pause:", error)
        );
    }, Math.max(wait, 0) + 1000);
    return () => clearTimeout(timer);
  }, [nextScheduleChange]);

  // Light, Dark or Match system. Until the user loads, keep what
  // the layout rendered, which is their saved choice or Match system.
  const savedTheme = user?.theme;
  const themePreference = isThemePreference(savedTheme)
    ? savedTheme
    : isThemePreference(document.documentElement.dataset.theme)
      ? document.documentElement.dataset.theme
      : "system";
  useEffect(() => applyTheme(themePreference), [themePreference]);

  // 12-hour, 24-hour or Auto (the device's locale) for every time
  // shown; formatters read it, useTimeFormat() re-renders on a change
  const savedTimeFormat = user?.time_format;
  useLayoutEffect(
    () => setTimeFormatPreference(savedTimeFormat),
    [savedTimeFormat]
  );

  // Local time: someone who never picked a time zone gets the
  // browser's, saved silently once. A zone the server refuses stays unset.
  const timeZoneSavedFor = useRef<number | null>(null);
  const userId = user?.id;
  const needsTimeZone = user?.time_zone === null;
  useEffect(() => {
    if (!userId || !needsTimeZone || timeZoneSavedFor.current === userId) return;
    timeZoneSavedFor.current = userId;
    const timeZone = browserTimeZone();
    if (!timeZone) return;
    usersService
      .update({ time_zone: timeZone })
      .then((response) =>
        setUser((current) =>
          current?.id === response.user.id
            ? { ...current, time_zone: response.user.time_zone }
            : current
        )
      )
      .catch((error) => console.warn("Failed to save time zone:", error));
  }, [userId, needsTimeZone]);

  // A reaction or a picked emoji the server has recorded goes first in the
  // quick reactions straight away; another device reads it on its next load
  useEffect(() => {
    const handleRecentEmoji = (event: Event) => {
      const emoji = (event as CustomEvent<string>).detail;
      setUser((current) =>
        current
          ? {
              ...current,
              recent_emoji: pushRecentEmoji(current.recent_emoji ?? [], emoji),
            }
          : current
      );
    };
    window.addEventListener(RECENT_EMOJI_EVENT, handleRecentEmoji);
    return () =>
      window.removeEventListener(RECENT_EMOJI_EVENT, handleRecentEmoji);
  }, []);

  // Coming back to the tab or the app reads the account again, so a skin
  // tone (or theme) picked in another tab or on another device applies here
  // too. At most every 30 seconds; a failure keeps what is shown.
  useEffect(() => {
    if (userId === undefined) return;
    let lastRead = Date.now();
    const reread = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastRead < USER_REREAD_INTERVAL_MS) return;
      lastRead = Date.now();
      usersService
        .current()
        .then((response) =>
          setUser((current) =>
            current?.id === response.user?.id ? response.user : current
          )
        )
        .catch((error) => console.warn("Failed to re-read the user:", error));
    };
    window.addEventListener("focus", reread);
    document.addEventListener("visibilitychange", reread);
    return () => {
      window.removeEventListener("focus", reread);
      document.removeEventListener("visibilitychange", reread);
    };
  }, [userId]);

  // The next launch draws from this
  useEffect(() => {
    if (user) cacheUser(user);
  }, [user]);

  // Drafts saved before they were keyed by user have no known owner
  const signedIn = user !== null;
  useEffect(() => {
    if (signedIn) dropLegacyDrafts();
  }, [signedIn]);

  // A 401 while signed in may mean this device was signed out elsewhere,
  // for example a phone that had no live connection
  useEffect(() => {
    if (userId === undefined) return;
    const onUnauthorized = () => {
      // The organizations cache is only a hint: rebuilt on the next list
      clearOrganizationCache(userId);
      void confirmSignedOut(userId);
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [userId]);

  useEffect(() => {
    if (!user) return;

    // Refresh the asset cookie periodically (server-side expiry is 24h).
    const interval = window.setInterval(() => {
      void issueAssetCookie();
    }, 12 * 60 * 60 * 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [user]);

  return (
    <AuthContext.Provider
      value={{ user, loading, setUser, refreshUser, issueAssetCookie }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
