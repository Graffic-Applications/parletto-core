import {
  createContext,
  useContext,
  useState,
  useEffect,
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
import { applyTheme, isThemePreference } from "../lib/utils/theme";
import { browserTimeZone } from "../lib/utils/localTime";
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

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // False once the server says there is no assets CDN; then there is nothing to refresh.
  const assetCookieEnabled = useRef(true);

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
        await issueAssetCookie();
      }
    } catch (error) {
      // A 401 just means nobody is logged in, which is normal on public pages.
      if (!(error instanceof ApiError && error.status === 401)) {
        console.error("Failed to fetch current user:", error);
      }
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // The React layout marks pages served without a session, so logged-out
    // visitors (login, sign-up) skip a request that can only return 401.
    if (document.body.dataset.loggedIn === "false") {
      setLoading(false);
      return;
    }
    refreshUser();
  }, []);

  // Browser notifications stay quiet while the user has paused them (PCORE-220)
  const notificationsPausedUntil = user?.notifications_paused_until ?? null;
  useEffect(() => {
    BrowserNotifications.setPausedUntil(notificationsPausedUntil);
  }, [notificationsPausedUntil]);

  // Light, Dark or Match system (PCORE-232). Until the user loads, keep what
  // the layout rendered, which is their saved choice or Match system.
  const savedTheme = user?.theme;
  const themePreference = isThemePreference(savedTheme)
    ? savedTheme
    : isThemePreference(document.documentElement.dataset.theme)
      ? document.documentElement.dataset.theme
      : "system";
  useEffect(() => applyTheme(themePreference), [themePreference]);

  // Local time (PCORE-240): someone who never picked a time zone gets the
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

  // Drafts saved before they were keyed by user have no known owner
  // (PCORE-236)
  const signedIn = user !== null;
  useEffect(() => {
    if (signedIn) dropLegacyDrafts();
  }, [signedIn]);

  // A 401 while signed in may mean this device was signed out elsewhere
  // (PCORE-279), for example a phone that had no live connection
  useEffect(() => {
    if (userId === undefined) return;
    const onUnauthorized = () => void confirmSignedOut(userId);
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
