// Local time in the user popover (PCORE-240). Time zones are IANA names, as
// the browser's Intl reports them and users.time_zone stores them.

// The browser's own zone, or null if Intl can't tell
export function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

// Minutes the zone is ahead of UTC at that moment (DST included)
export function zoneOffsetMinutes(timeZone: string, date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  const wallClockAsUtc = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour") % 24,
    part("minute"),
    part("second")
  );
  const wholeSeconds = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((wallClockAsUtc - wholeSeconds) / 60_000);
}

// "3:42 PM", the format of message times, whatever the browser's locale
export function formatTimeIn(timeZone: string, date: Date): string {
  const local = new Date(date.getTime() + zoneOffsetMinutes(timeZone, date) * 60_000);
  const hours = local.getUTCHours();
  const minutes = String(local.getUTCMinutes()).padStart(2, "0");
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

// "2 h", "5 h 30 min", "45 min"
function formatDifference(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) return `${hours} h`;
  return hours === 0 ? `${rest} min` : `${hours} h ${rest} min`;
}

// "3:42 PM local time (2 h ahead)" for someone in theirZone, seen from
// yourZone; no parenthesis when the clocks agree. Null when their zone is
// unset or unknown to this browser.
export function localTimeLine(
  theirZone: string | null | undefined,
  yourZone: string | null | undefined,
  now: Date
): string | null {
  if (!theirZone || !isValidTimeZone(theirZone)) return null;

  const line = `${formatTimeIn(theirZone, now)} local time`;
  if (!yourZone || !isValidTimeZone(yourZone)) return line;

  const difference =
    zoneOffsetMinutes(theirZone, now) - zoneOffsetMinutes(yourZone, now);
  if (difference === 0) return line;
  return `${line} (${formatDifference(Math.abs(difference))} ${difference > 0 ? "ahead" : "behind"})`;
}

// Every zone this browser knows, with the current one kept even if the
// browser lists it under another name (e.g. "Asia/Calcutta")
export function timeZoneOptions(current: string | null | undefined): string[] {
  const supportedValuesOf = (
    Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
  ).supportedValuesOf;
  const zones = supportedValuesOf ? supportedValuesOf("timeZone") : [];
  const list = zones.includes("UTC") ? [...zones] : [...zones, "UTC"];
  if (current && !list.includes(current)) list.push(current);
  return list.sort();
}
