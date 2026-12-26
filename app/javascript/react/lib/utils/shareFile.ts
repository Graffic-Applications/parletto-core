// Whether the browser can hand a file to the share sheet. Android's WebView
// has no Web Share at all.
export const canShareFiles = () =>
  typeof navigator !== "undefined" &&
  typeof navigator.share === "function" &&
  typeof navigator.canShare === "function";

/**
 * A file on the assets CDN (or the app's /uploads) as a File for
 * navigator.share, or null where it can't be shared. The assets Worker
 * answers the app with CORS; a storage redirect wouldn't.
 */
export async function fetchShareableFile(
  url: string,
  filename: string,
  fallbackType = "application/octet-stream"
): Promise<File | null> {
  if (!canShareFiles()) return null;
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  const file = new File([blob], filename, { type: blob.type || fallbackType });
  return navigator.canShare({ files: [file] }) ? file : null;
}

/**
 * Downloads a file in the same tab, never a new one: the native shells open
 * a new tab in a browser without the web view's cookie. url should be the
 * app's /uploads link, which redirects to a signed storage URL; Android's
 * web view hands it to its download manager with the session cookie.
 */
export function downloadFile(url: string, filename: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * Opens the share sheet with the file. "shared" also covers the person
 * dismissing the sheet; "failed" means the caller should fall back to a
 * download (the browser refused, e.g. iOS when the tap is too long ago).
 */
export async function shareFile(file: File): Promise<"shared" | "failed"> {
  try {
    await navigator.share({ files: [file] });
    return "shared";
  } catch (error) {
    return (error as DOMException)?.name === "AbortError" ? "shared" : "failed";
  }
}
