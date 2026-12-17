/**
 * Browser and operating system detection utility.
 */

export interface BrowserInfo {
  name: BrowserName;
  version: string;
}

export type BrowserName =
  | "Chrome"
  | "Firefox"
  | "Safari"
  | "Opera"
  | "Edge"
  | "Unknown";

export type OSName =
  | "Mac"
  | "Windows"
  | "Linux"
  | "iOS"
  | "Android"
  | "Unknown";

export interface HelpLinks {
  browserName: BrowserName;
  browserVersion: string;
  osName: OSName;
  browserHelpUrl: string | null;
  osHelpUrl: string | null;
}

/**
 * Detects the browser name and version.
 * @returns Object with browser name and version
 */
export function detectBrowser(): BrowserInfo {
  const userAgent = navigator.userAgent;
  let browser: BrowserName = "Unknown";
  let version = "";

  // Chrome (also matches Edge Chromium)
  if (userAgent.indexOf("Chrome") > -1 && userAgent.indexOf("Edg") === -1) {
    browser = "Chrome";
    const match = userAgent.match(/Chrome\/(\d+)/);
    version = match ? match[1] : "";
  }
  // Firefox
  else if (userAgent.indexOf("Firefox") > -1) {
    browser = "Firefox";
    const match = userAgent.match(/Firefox\/(\d+)/);
    version = match ? match[1] : "";
  }
  // Safari
  else if (
    userAgent.indexOf("Safari") > -1 &&
    userAgent.indexOf("Chrome") === -1
  ) {
    browser = "Safari";
    const match = userAgent.match(/Version\/(\d+)/);
    version = match ? match[1] : "";
  }
  // Opera
  else if (userAgent.indexOf("Opera") > -1 || userAgent.indexOf("OPR") > -1) {
    browser = "Opera";
    const match = userAgent.match(/(?:Opera|OPR)\/(\d+)/);
    version = match ? match[1] : "";
  }
  // Edge (Chromium-based)
  else if (userAgent.indexOf("Edg") > -1) {
    browser = "Edge";
    const match = userAgent.match(/Edg\/(\d+)/);
    version = match ? match[1] : "";
  }

  return { name: browser, version: version };
}

/**
 * Detects the operating system.
 * @returns Operating system name
 */
export function detectOS(): OSName {
  const userAgent = navigator.userAgent;
  const platform = navigator.platform;

  // macOS
  if (platform.indexOf("Mac") > -1 || userAgent.indexOf("Mac OS X") > -1) {
    return "Mac";
  }
  // Windows
  else if (platform.indexOf("Win") > -1 || userAgent.indexOf("Windows") > -1) {
    return "Windows";
  }
  // Linux
  else if (platform.indexOf("Linux") > -1) {
    return "Linux";
  }
  // iOS
  else if (userAgent.indexOf("iPhone") > -1 || userAgent.indexOf("iPad") > -1) {
    return "iOS";
  }
  // Android
  else if (userAgent.indexOf("Android") > -1) {
    return "Android";
  }

  return "Unknown";
}

/**
 * Detects if the current device is a mobile device.
 * Checks both user agent and viewport width.
 * @returns true if the device is mobile, false otherwise
 */
export function isMobileDevice(): boolean {
  if (typeof window === "undefined") return false;

  // Check user agent for mobile devices
  const isMobileUA =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    );

  // Check viewport width (mobile breakpoint)
  const isMobileViewport = window.matchMedia("(max-width: 768px)").matches;

  return isMobileUA || isMobileViewport;
}

/**
 * Whether focusing a text field would pop up an on-screen keyboard over
 * the page: a phone (or the Android app), a narrow viewport, or a touch
 * screen as the main pointer (an iPad reports a Mac user agent). Composers
 * don't focus themselves there; the user taps them when they want to type.
 */
export function focusPopsKeyboard(): boolean {
  if (typeof window === "undefined") return false;
  return isMobileDevice() || window.matchMedia("(pointer: coarse)").matches;
}

/**
 * Gets help links for browser and OS.
 * @returns Object with browserHelpUrl and osHelpUrl
 */
export function getHelpLinks(): HelpLinks {
  const browser = detectBrowser();
  const os = detectOS();

  // Browser help URLs
  const browserHelpUrls: Partial<Record<BrowserName, string>> = {
    Chrome:
      "https://support.google.com/chrome/answer/3220216?hl=en&co=GENIE.Platform%3DDesktop",
    Firefox: "https://support.mozilla.org/en-US/kb/push-notifications-firefox",
    Safari: "https://support.apple.com/en-tm/guide/safari/sfri40734/mac",
    Opera: "https://help.opera.com/en/latest/web-preferences/#notifications",
    Edge: "https://support.google.com/chrome/answer/3220216?hl=en&co=GENIE.Platform%3DDesktop", // Edge uses similar settings to Chrome
  };

  // OS help URLs
  const osHelpUrls: Partial<Record<OSName, string>> = {
    Mac: "https://support.apple.com/en-tm/guide/mac-help/mh40583/mac",
    Windows:
      "https://support.microsoft.com/en-us/windows/notifications-and-do-not-disturb-in-windows-feeca47f-0baf-5680-16f0-8801db1a8466",
  };

  return {
    browserName: browser.name,
    browserVersion: browser.version,
    osName: os,
    browserHelpUrl: browserHelpUrls[browser.name] || null,
    osHelpUrl: osHelpUrls[os] || null,
  };
}
