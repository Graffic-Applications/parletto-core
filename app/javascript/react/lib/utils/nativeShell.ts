/**
 * The iOS and Android apps (mobile/, docs/mobile.md) load this web app from
 * the server the user picked, with "ParlettoApp/<version>" appended to the
 * user agent.
 */
export function inNativeShell(userAgent: string = navigator.userAgent): boolean {
  return /\bParlettoApp\//.test(userAgent);
}

/**
 * The iOS app, whose web view has its own swipe back from the left edge
 * (ParlettoServer.swift). An iPad's web view says "Macintosh".
 */
export function inIOSShell(userAgent: string = navigator.userAgent): boolean {
  return inNativeShell(userAgent) && /\b(iPhone|iPad|iPod|Macintosh)\b/.test(userAgent);
}

/** The shell intercepts this navigation and shows its connect page. */
export const CHANGE_SERVER_URL = "parletto-shell://change-server";
