/**
 * Utility functions for formatting timestamps in the user's local timezone.
 * These functions match the behavior of the Rails local_time_format helper.
 */

/**
 * Formats a timestamp in the user's local timezone.
 * Matches the Rails local_time_format helper behavior.
 * @param {string|Date} timestamp - ISO string or Date object
 * @param {string|null} format - Optional custom format string (not currently used in JS)
 * @returns {string} Formatted timestamp string
 */
export function formatLocalTime(timestamp, format = null) {
  if (!timestamp) return "";

  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  
  // Check if date is valid
  if (isNaN(date.getTime())) return "";

  // Get today and yesterday in user's local timezone
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  
  const dateOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  
  // Format time (12-hour format with AM/PM)
  const timeStr = date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });

  // Smart date formatting (matches Rails helper)
  if (dateOnly.getTime() === today.getTime()) {
    return `today at ${timeStr}`;
  } else if (dateOnly.getTime() === yesterday.getTime()) {
    return `yesterday at ${timeStr}`;
  } else {
    // Format as "Mon DD at HH:MM AM/PM"
    const month = date.toLocaleDateString("en-US", { month: "short" });
    const day = date.getDate();
    return `${month} ${day} at ${timeStr}`;
  }
}

/**
 * Formats a timestamp for display in notifications (simpler format).
 * @param {string|Date} timestamp - ISO string or Date object
 * @returns {string} Formatted time string
 */
export function formatTimeForNotification(timestamp) {
  if (!timestamp) return "";

  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  
  // Check if date is valid
  if (isNaN(date.getTime())) return "";

  // Use browser's locale-aware time formatting
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
}

