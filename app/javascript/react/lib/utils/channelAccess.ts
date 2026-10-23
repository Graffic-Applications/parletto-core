import { ApiError } from "../api";

/**
 * The API answers 404 for anything in a private channel or DM the user is not
 * (or no longer) a member of, the same as for a channel or message that
 * doesn't exist. Components report those 404s here instead of showing their
 * own error; the channel page listens, reloads the channel and either shows
 * its "Channel not found" state or, if the channel is still there, a notice
 * that the message is gone.
 */
export const CHANNEL_NOT_FOUND_EVENT = "parletto:channel-not-found";

export interface ChannelNotFoundDetail {
  channelId: number;
  // Shown when the channel is still accessible, so only the item is missing
  missingItemMessage?: string;
}

export function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/**
 * Reports a 404 from a request scoped to channelId. Returns true when the
 * error was a 404 (the caller should then skip its own error message).
 */
export function reportChannelNotFound(
  error: unknown,
  channelId: number,
  missingItemMessage?: string
): boolean {
  if (!isNotFoundError(error)) return false;
  window.dispatchEvent(
    new CustomEvent<ChannelNotFoundDetail>(CHANNEL_NOT_FOUND_EVENT, {
      detail: { channelId, missingItemMessage },
    })
  );
  return true;
}
