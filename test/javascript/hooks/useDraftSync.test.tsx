/**
 * PCORE-667: localStorage drafts are mirrored to the server so they follow
 * the user to their other devices. The API and the cable stream are faked.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";

const mockHandlers: Array<(data: Record<string, unknown>) => void> = [];
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: Record<string, unknown>) => void) => {
    mockHandlers.push(handler);
  },
}));

const mockList = jest.fn();
const mockSave = jest.fn();
const mockDiscard = jest.fn();
jest.mock("../../../app/javascript/react/lib/services/drafts", () => ({
  draftsService: {
    list: (...args: unknown[]) => mockList(...args),
    save: (...args: unknown[]) => mockSave(...args),
    discard: (...args: unknown[]) => mockDiscard(...args),
  },
}));

import { useDraftSync } from "../../../app/javascript/react/lib/hooks/useDraftSync";
import {
  discardDraft,
  readStored,
  writeDraft,
} from "../../../app/javascript/react/lib/utils/drafts";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER = 5;
const ORG = 1;
const CHANNEL_KEY = "draft:5:1:channel:7";
const THREAD_KEY = "draft:5:1:thread:30";

const serverDraft = (overrides: Record<string, unknown> = {}) => ({
  organization_id: ORG,
  channel_id: 7,
  parent_message_id: null,
  body: "<div>On the server</div>",
  updated_at: "2026-10-28T12:00:00.000Z",
  ...overrides,
});

const flush = () => act(async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
});

describe("useDraftSync", () => {
  let container: HTMLDivElement;
  let root: Root;

  const Harness = () => {
    useDraftSync(USER, ORG);
    return null;
  };

  const mount = async () => {
    act(() => root.render(<Harness />));
    await flush();
  };

  const push = (data: Record<string, unknown>) =>
    act(() => mockHandlers[mockHandlers.length - 1]({ type: "draft_update", ...data }));

  beforeEach(() => {
    window.localStorage.clear();
    mockHandlers.length = 0;
    mockList.mockReset().mockResolvedValue({ success: true, drafts: [] });
    mockSave.mockReset().mockImplementation((_where, body: string) =>
      Promise.resolve({
        success: true,
        draft: serverDraft({ body, updated_at: "2026-10-28T12:05:00.000Z" }),
      })
    );
    mockDiscard.mockReset().mockResolvedValue({ success: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("brings in the server's drafts, a thread's with its channel", async () => {
    mockList.mockResolvedValue({
      success: true,
      drafts: [serverDraft(), serverDraft({ parent_message_id: 30, body: "<div>Reply</div>" })],
    });

    await mount();

    expect(readStored(CHANNEL_KEY)).toMatchObject({ html: "<div>On the server</div>", synced: true });
    expect(readStored(THREAD_KEY)).toMatchObject({ html: "<div>Reply</div>", channelId: 7, synced: true });
    expect(mockSave).not.toHaveBeenCalled();
  });

  it("drops a synced draft the server no longer has, and sends an unsynced one", async () => {
    window.localStorage.setItem(
      CHANNEL_KEY,
      JSON.stringify({ html: "<div>Sent elsewhere</div>", savedAt: "2026-10-28T11:00:00.000Z", channelId: null, synced: true })
    );
    // Typed before syncing existed, or offline
    window.localStorage.setItem("draft:5:1:channel:8", "<div>Only here</div>");

    await mount();

    expect(readStored(CHANNEL_KEY)).toBeNull();
    expect(mockSave).toHaveBeenCalledWith({ channelId: 8, parentMessageId: null }, "<div>Only here</div>");
    expect(readStored("draft:5:1:channel:8")?.synced).toBe(true);
  });

  it("keeps the newer of an unsynced local draft and the server's", async () => {
    window.localStorage.setItem(
      CHANNEL_KEY,
      JSON.stringify({ html: "<div>Newer here</div>", savedAt: "2026-10-28T12:30:00.000Z", channelId: 7, synced: false })
    );
    mockList.mockResolvedValue({ success: true, drafts: [serverDraft()] });

    await mount();

    expect(mockSave).toHaveBeenCalledWith({ channelId: 7, parentMessageId: null }, "<div>Newer here</div>");
  });

  it("sends what this tab saves, and removes it by its channel and thread", async () => {
    await mount();

    act(() => writeDraft(THREAD_KEY, "<div>Reply</div>", 7));
    await flush();
    expect(mockSave).toHaveBeenCalledWith({ channelId: 7, parentMessageId: 30 }, "<div>Reply</div>");
    expect(readStored(THREAD_KEY)?.synced).toBe(true);

    act(() => discardDraft(THREAD_KEY));
    await flush();
    expect(mockDiscard).toHaveBeenCalledWith({ channelId: 7, parentMessageId: 30 });
  });

  it("retries a removal that failed on the next merge", async () => {
    await mount();
    act(() => writeDraft(CHANNEL_KEY, "<div>Hi</div>", 7));
    await flush();
    mockDiscard.mockRejectedValueOnce(new Error("offline"));

    act(() => discardDraft(CHANNEL_KEY));
    await flush();
    mockList.mockResolvedValue({ success: true, drafts: [serverDraft()] });
    act(() => mockHandlers[mockHandlers.length - 1]({ type: "reconnected" }));
    await flush();

    expect(mockDiscard).toHaveBeenCalledTimes(2);
    expect(readStored(CHANNEL_KEY)).toBeNull();
  });

  it("applies another device's push, but not over unsent changes here", async () => {
    await mount();

    push(serverDraft({ body: "<div>From my phone</div>" }));
    expect(readStored(CHANNEL_KEY)).toMatchObject({ html: "<div>From my phone</div>", synced: true });

    push(serverDraft({ body: null, updated_at: "2026-10-28T12:10:00.000Z" }));
    expect(readStored(CHANNEL_KEY)).toBeNull();

    // Typed here, the save still on its way
    mockSave.mockReturnValueOnce(new Promise(() => {}));
    act(() => writeDraft(CHANNEL_KEY, "<div>Mine</div>", 7));
    push(serverDraft({ body: "<div>Older</div>", updated_at: "2026-10-28T12:20:00.000Z" }));
    expect(readStored(CHANNEL_KEY)).toMatchObject({ html: "<div>Mine</div>", synced: false });
  });

  it("ignores sign-out clearing this device's drafts", async () => {
    await mount();
    act(() => writeDraft(CHANNEL_KEY, "<div>Hi</div>", 7));
    await flush();

    act(() => {
      window.localStorage.removeItem(CHANNEL_KEY);
      window.dispatchEvent(new CustomEvent("parletto:drafts-changed"));
    });
    await flush();

    expect(mockDiscard).not.toHaveBeenCalled();
  });
});
