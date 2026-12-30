/**
 * A device signed out elsewhere: "Where you're signed in", a
 * password change, "Sign out all other sessions" or account deletion ends
 * this browser's session. The live connection then closes for good and every
 * request answers 401. Confirm once that the session is gone and, if so,
 * leave like Logout does, landing on the sign-in page with a notice.
 */
import { clearUserDrafts } from "./drafts";
import { clearUserPendingMessages } from "../pendingMessages";
import { clearUserRecentSearches } from "./recentSearches";
import { clearOrganizationCache } from "./organizationCache";
import { loadPage } from "./fullPageLoad";
import { clearAppBadge } from "./appBadge";
import { clearOfflineShell } from "./offlineShell";

// SessionsController#new turns this into "You were signed out of this device."
export const SIGNED_OUT_PATH = "/login?signed_out=1";

// The API client fires this on any 401; AuthContext, which knows whether
// someone is signed in, answers with confirmSignedOut.
export const UNAUTHORIZED_EVENT = "parletto:unauthorized";

let pending: Promise<boolean> | null = null;

// This device is signing itself out (Logout, deleting the account): its own
// cable closes too, but that page already goes where it should.
let signingOut = false;

export const setSigningOut = (value: boolean) => {
  signingOut = value;
  // The installed app's icon must not keep this person's unread count, nor
  // the device their app to open offline
  if (value) {
    clearAppBadge();
    clearOfflineShell();
  }
};

const sessionEnded = async (): Promise<boolean> => {
  try {
    // Plain fetch, so a 401 here does not fire UNAUTHORIZED_EVENT again
    const response = await fetch("/api/v1/users/current", {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });
    return response.status === 401;
  } catch {
    // Offline: nothing to conclude
    return false;
  }
};

/**
 * Resolves true when the session is gone and the browser is on its way to
 * the sign-in page. Calls made while a check is running share it.
 */
export const confirmSignedOut = (userId: number | null): Promise<boolean> => {
  if (signingOut) return Promise.resolve(false);
  if (!pending) {
    pending = sessionEnded()
      .then((ended) => {
        if (ended && !signingOut) {
          // The next person on this browser must not see them
          if (userId !== null) {
            clearUserDrafts(userId);
            clearUserPendingMessages(userId);
            clearUserRecentSearches(userId);
            clearOrganizationCache(userId);
          }
          clearAppBadge();
          loadPage(SIGNED_OUT_PATH);
        }
        return ended && !signingOut;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
};

/** Tell the app a request came back 401. Ignored while nobody is signed in. */
export const notifyUnauthorized = () => {
  window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
};
