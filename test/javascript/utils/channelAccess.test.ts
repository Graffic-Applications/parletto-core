/**
 * PCORE-91: 404s from channel-scoped requests (the API's answer for
 * non-members of private channels and DMs) are reported to the channel page.
 */
import { ApiError } from "../../../app/javascript/react/lib/api";
import {
  CHANNEL_NOT_FOUND_EVENT,
  isNotFoundError,
  reportChannelNotFound,
} from "../../../app/javascript/react/lib/utils/channelAccess";

describe("channelAccess", () => {
  let listener: jest.Mock;

  beforeEach(() => {
    listener = jest.fn();
    window.addEventListener(CHANNEL_NOT_FOUND_EVENT, listener);
  });

  afterEach(() => window.removeEventListener(CHANNEL_NOT_FOUND_EVENT, listener));

  it("recognises only API 404s", () => {
    expect(isNotFoundError(new ApiError("Resource not found", 404, null))).toBe(true);
    expect(isNotFoundError(new ApiError("Permission denied", 403, null))).toBe(false);
    expect(isNotFoundError(new Error("404"))).toBe(false);
    expect(isNotFoundError(undefined)).toBe(false);
  });

  it("reports a 404 with the channel and returns true", () => {
    const handled = reportChannelNotFound(
      new ApiError("Resource not found", 404, null),
      6,
      "That thread is no longer available."
    );

    expect(handled).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].detail).toEqual({
      channelId: 6,
      missingItemMessage: "That thread is no longer available.",
    });
  });

  it("leaves other errors to the caller", () => {
    expect(reportChannelNotFound(new ApiError("Oops", 500, null), 6)).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });
});
