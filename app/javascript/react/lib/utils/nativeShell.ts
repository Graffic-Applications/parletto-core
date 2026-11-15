/**
 * The iOS and Android apps (mobile/, docs/mobile.md) load this web app from
 * the server the user picked, with "ParlettoApp/<version>" appended to the
 * user agent.
 */
export function inNativeShell(userAgent: string = navigator.userAgent): boolean {
  return /\bParlettoApp\//.test(userAgent);
}

/** The shell intercepts this navigation and shows its connect page. */
export const CHANGE_SERVER_URL = "parletto-shell://change-server";
