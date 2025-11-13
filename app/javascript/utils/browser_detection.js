/**
 * Browser and operating system detection utility.
 */

/**
 * Detects the browser name and version.
 * @returns {object} Object with browser name and version
 */
export function detectBrowser() {
  const userAgent = navigator.userAgent;
  let browser = "Unknown";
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
 * @returns {string} Operating system name
 */
export function detectOS() {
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
 * Gets help links for browser and OS.
 * @returns {object} Object with browserHelpUrl and osHelpUrl
 */
export function getHelpLinks() {
  const browser = detectBrowser();
  const os = detectOS();

  // Browser help URLs
  const browserHelpUrls = {
    Chrome:
      "https://support.google.com/chrome/answer/3220216?hl=en&co=GENIE.Platform%3DDesktop",
    Firefox: "https://support.mozilla.org/en-US/kb/push-notifications-firefox",
    Safari: "https://support.apple.com/en-tm/guide/safari/sfri40734/mac",
    Opera: "https://help.opera.com/en/latest/web-preferences/#notifications",
    Edge: "https://support.google.com/chrome/answer/3220216?hl=en&co=GENIE.Platform%3DDesktop", // Edge uses similar settings to Chrome
  };

  // OS help URLs
  const osHelpUrls = {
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
