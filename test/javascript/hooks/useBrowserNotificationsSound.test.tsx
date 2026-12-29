/**
 * The notification sound (PCORE-846): a message that notifies the user plays
 * it once, with "Play a sound for notifications" on. Not with it off, while
 * notifications are paused, for the user's own message, in a muted or
 * "Only mentions" channel's plain messages, for the channel in view in a
 * visible tab, or in the phone apps. A browser refusing to play before any
 * click makes no noise in the console.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { useBrowserNotifications } from "../../../app/javascript/react/lib/hooks/useBrowserNotifications";
import { BrowserNotifications } from "../../../app/javascript/react/lib/utils/browserNotifications";
import {
  NOTIFICATION_SOUND_URL,
  playNotificationSound,
  resetNotificationSound,
} from "../../../app/javascript/react/lib/utils/notificationSound";
import { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/ThreadPanelContext", () => ({
  useThreadPanel: () => ({ openThreadId: null, channelId: null }),
}));

let mockUser: { id: number; notification_sound?: boolean } = { id: 1 };
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser, setUser: jest.fn() }),
}));

const play = jest.fn();
const AudioMock = jest.fn(() => ({ play, currentTime: 0 }));
const originalAudio = global.Audio;
const originalUserAgent = navigator.userAgent;

let handle: (data: NotificationData) => void;
const Harness = () => {
  handle = useBrowserNotifications().handleBrowserNotification;
  return null;
};

let container: HTMLDivElement;
let root: Root;

const setVisibility = (value: "visible" | "hidden") =>
  Object.defineProperty(document, "visibilityState", { writable: true, value });

const setUserAgent = (value: string) =>
  Object.defineProperty(navigator, "userAgent", { configurable: true, value });

// The page shows channel 99 of organization 7
const render = () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MemoryRouter initialEntries={["/organizations/7/channels/99"]}>
        <Harness />
      </MemoryRouter>
    )
  );
};

beforeEach(() => {
  mockUser = { id: 1 };
  play.mockReset().mockResolvedValue(undefined);
  AudioMock.mockClear();
  global.Audio = AudioMock as unknown as typeof Audio;
  resetNotificationSound();
  setVisibility("hidden");
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  BrowserNotifications.setPausedUntil(null);
  setVisibility("visible");
  setUserAgent(originalUserAgent);
  global.Audio = originalAudio;
});

const payload = (overrides: Partial<NotificationData>): NotificationData => ({
  type: "mention",
  channel_id: 5,
  channel_name: "release-planning",
  channel_kind: "public_channel",
  sender_name: "Ana",
  message_preview: "@you shipping today",
  message_id: 300,
  is_mention: true,
  notification_level: "all",
  ...overrides,
});

describe("the notification sound", () => {
  it("plays once for a mention, with the preference on by default", () => {
    render();
    handle(payload({}));
    expect(AudioMock).toHaveBeenCalledWith(NOTIFICATION_SOUND_URL);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("plays for a DM, an All messages channel and a followed thread's reply", () => {
    render();
    handle(payload({ type: "new_message", channel_kind: "dm", is_mention: false }));
    handle(payload({ type: "new_message", channel_id: 6, is_mention: false }));
    handle(payload({ type: "thread_reply", root_message_id: 40, is_mention: false }));
    expect(play).toHaveBeenCalledTimes(3);
    // One element, replayed
    expect(AudioMock).toHaveBeenCalledTimes(1);
  });

  it("plays without the browser's notification permission", () => {
    const permission = Object.getOwnPropertyDescriptor(Notification, "permission");
    Object.defineProperty(Notification, "permission", { configurable: true, value: "denied" });
    try {
      render();
      handle(payload({}));
      expect(play).toHaveBeenCalledTimes(1);
    } finally {
      if (permission) Object.defineProperty(Notification, "permission", permission);
    }
  });

  it("does not play with the preference off", () => {
    mockUser = { id: 1, notification_sound: false };
    render();
    handle(payload({}));
    handle(payload({ type: "new_message", channel_kind: "dm", is_mention: false }));
    expect(play).not.toHaveBeenCalled();
  });

  it("does not play while notifications are paused", () => {
    BrowserNotifications.setPausedUntil(new Date(Date.now() + 60 * 60 * 1000));
    render();
    handle(payload({}));
    expect(play).not.toHaveBeenCalled();
  });

  it("plays again once a pause has run out", () => {
    BrowserNotifications.setPausedUntil(new Date(Date.now() - 1000));
    render();
    handle(payload({}));
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("does not play for the user's own message or reply", () => {
    render();
    handle(payload({ type: "own_message", is_mention: false }));
    handle(payload({ type: "own_thread_reply", root_message_id: 40, is_mention: false }));
    expect(play).not.toHaveBeenCalled();
  });

  it("does not play for a plain message in a muted, Only mentions or Nothing channel", () => {
    render();
    handle(payload({ type: "new_message", is_mention: false, notification_level: "muted" }));
    handle(payload({ type: "new_message", is_mention: false, notification_level: "mentions" }));
    handle(payload({ type: "new_message", is_mention: false, notification_level: "nothing" }));
    handle(payload({ notification_level: "nothing" }));
    expect(play).not.toHaveBeenCalled();
  });

  it("plays for a mention in a muted channel, as its popup shows", () => {
    render();
    handle(payload({ notification_level: "muted" }));
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("does not play for the channel in view in a visible tab", () => {
    setVisibility("visible");
    render();
    handle(payload({ channel_id: 99 }));
    expect(play).not.toHaveBeenCalled();
  });

  it("plays for the channel in view once the tab is in the background", () => {
    render();
    handle(payload({ channel_id: 99 }));
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("plays in a visible tab for another channel", () => {
    setVisibility("visible");
    render();
    handle(payload({ channel_id: 5 }));
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("does not play in the phone apps, whose push plays the system sound", () => {
    setUserAgent(`${originalUserAgent} ParlettoApp/1.4.0`);
    render();
    handle(payload({}));
    expect(play).not.toHaveBeenCalled();
  });
});

describe("playNotificationSound", () => {
  beforeEach(() => render());

  it("swallows a browser's refusal to play before any click", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    const unhandled = jest.fn();
    process.on("unhandledRejection", unhandled);
    play.mockRejectedValue(new DOMException("play() failed", "NotAllowedError"));
    try {
      playNotificationSound();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(play).toHaveBeenCalledTimes(1);
      expect(unhandled).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
      consoleError.mockRestore();
    }
  });

  it("does nothing where the element can't be made", () => {
    AudioMock.mockImplementationOnce(() => {
      throw new Error("no audio");
    });
    expect(() => playNotificationSound()).not.toThrow();
  });
});
