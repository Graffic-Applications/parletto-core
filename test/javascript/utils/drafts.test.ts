/**
 * The composer drafts in localStorage, listed per organization for
 * the Drafts page and the sidebar's pencil. Keyed by user too, and
 * removed on sign-out.
 */
import {
  DRAFTS_CHANGED_EVENT,
  clearUserDrafts,
  discardDraft,
  draftKey,
  dropLegacyDrafts,
  draftText,
  listDrafts,
  markDraftSynced,
  parseDraftKey,
  parseDraftValue,
  readDraft,
  readStored,
  writeDraft,
} from "../../../app/javascript/react/lib/utils/drafts";

describe("drafts", () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.useFakeTimers().setSystemTime(new Date("2026-10-28T12:00:00Z"));
  });

  afterEach(() => jest.useRealTimers());

  it("parses channel and thread keys and ignores anything else", () => {
    expect(draftKey(5, 3, "channel", 42)).toBe("draft:5:3:channel:42");
    expect(parseDraftKey(draftKey(5, 3, "channel", 42))).toEqual({
      userId: 5,
      organizationId: 3,
      scope: "channel",
      id: 42,
    });
    expect(parseDraftKey("draft:5:3:thread:9")).toEqual({
      userId: 5,
      organizationId: 3,
      scope: "thread",
      id: 9,
    });
    expect(parseDraftKey("draft:5:3:poll:9")).toBeNull();
    expect(parseDraftKey("draft:x:3:channel:9")).toBeNull();
    // Keys from before drafts had a user
    expect(parseDraftKey("draft:3:channel:9")).toBeNull();
    expect(parseDraftKey("drafts-pinned")).toBeNull();
  });

  it("stores the html with a saved time and the thread's channel", () => {
    writeDraft("draft:5:1:thread:9", "<div>Reply</div>", 4);

    expect(JSON.parse(window.localStorage.getItem("draft:5:1:thread:9")!)).toEqual({
      html: "<div>Reply</div>",
      savedAt: "2026-10-28T12:00:00.000Z",
      channelId: 4,
      synced: false,
    });
    expect(readDraft("draft:5:1:thread:9")).toBe("<div>Reply</div>");
  });

  it("still reads drafts saved as bare html", () => {
    window.localStorage.setItem("draft:5:1:channel:7", "<div>Old</div>");

    expect(readDraft("draft:5:1:channel:7")).toBe("<div>Old</div>");
    expect(parseDraftValue("<div>Old</div>")).toEqual({
      html: "<div>Old</div>",
      savedAt: null,
      channelId: null,
      synced: false,
    });
    // Text that merely starts with a brace isn't mistaken for the new format
    expect(parseDraftValue("{not json")?.html).toBe("{not json");
  });

  it("lists only the organization's drafts, newest first, threads with their channel", () => {
    window.localStorage.setItem("draft:5:1:channel:7", "<div>Old one</div>");
    writeDraft("draft:5:1:channel:8", "<div>Older</div>");
    jest.setSystemTime(new Date("2026-10-28T12:05:00Z"));
    writeDraft("draft:5:1:thread:30", "<div>Newest</div>", 8);
    writeDraft("draft:5:2:channel:7", "<div>Other org</div>");
    writeDraft("draft:6:1:channel:7", "<div>Someone else's</div>");
    window.localStorage.setItem("unrelated", "x");

    const drafts = listDrafts(5, 1);

    expect(drafts.map((d) => [d.scope, d.id, d.channelId])).toEqual([
      ["thread", 30, 8],
      ["channel", 8, 8],
      ["channel", 7, 7],
    ]);
    expect(drafts[0].savedAt).toBe("2026-10-28T12:05:00.000Z");
    expect(drafts[2].savedAt).toBeNull();
    expect(listDrafts(5, 2).map((d) => d.html)).toEqual(["<div>Other org</div>"]);
    expect(listDrafts(5, 3)).toEqual([]);
    expect(listDrafts(6, 1).map((d) => d.html)).toEqual(["<div>Someone else's</div>"]);
  });

  it("clears only the signed-out user's drafts, in every organization", () => {
    writeDraft("draft:5:1:channel:7", "<div>Mine</div>");
    writeDraft("draft:5:2:thread:30", "<div>Mine too</div>", 8);
    writeDraft("draft:6:1:channel:7", "<div>Theirs</div>");
    window.localStorage.setItem("unrelated", "x");
    const changed = jest.fn();
    window.addEventListener(DRAFTS_CHANGED_EVENT, changed);

    clearUserDrafts(5);

    expect(listDrafts(5, 1)).toEqual([]);
    expect(listDrafts(5, 2)).toEqual([]);
    expect(listDrafts(6, 1).map((d) => d.html)).toEqual(["<div>Theirs</div>"]);
    expect(window.localStorage.getItem("unrelated")).toBe("x");
    expect(changed).toHaveBeenCalledTimes(1);
    window.removeEventListener(DRAFTS_CHANGED_EVENT, changed);
  });

  it("drops drafts saved before keys had a user", () => {
    window.localStorage.setItem("draft:1:channel:7", "<div>Whose?</div>");
    window.localStorage.setItem("draft:1:thread:9", "{}");
    writeDraft("draft:5:1:channel:7", "<div>Mine</div>");

    dropLegacyDrafts();

    expect(window.localStorage.getItem("draft:1:channel:7")).toBeNull();
    expect(window.localStorage.getItem("draft:1:thread:9")).toBeNull();
    expect(readDraft("draft:5:1:channel:7")).toBe("<div>Mine</div>");
  });

  it("discards a draft and tells listeners about each change", () => {
    const changed = jest.fn();
    window.addEventListener(DRAFTS_CHANGED_EVENT, changed);

    writeDraft("draft:5:1:channel:7", "<div>Hi</div>");
    // The same text again is not a change
    writeDraft("draft:5:1:channel:7", "<div>Hi</div>");
    expect(changed).toHaveBeenCalledTimes(1);

    discardDraft("draft:5:1:channel:7");
    expect(changed).toHaveBeenCalledTimes(2);
    expect(window.localStorage.getItem("draft:5:1:channel:7")).toBeNull();
    expect(listDrafts(5, 1)).toEqual([]);

    // Nothing to remove
    discardDraft("draft:5:1:channel:7");
    expect(changed).toHaveBeenCalledTimes(2);
    window.removeEventListener(DRAFTS_CHANGED_EVENT, changed);
  });

  it("tells listeners whether a change came from another device", () => {
    const details: unknown[] = [];
    const changed = (event: Event) =>
      details.push((event as CustomEvent).detail);
    window.addEventListener(DRAFTS_CHANGED_EVENT, changed);

    writeDraft("draft:5:1:channel:7", "<div>Here</div>");
    writeDraft("draft:5:1:channel:7", "<div>There</div>", 7, {
      remote: true,
      savedAt: "2026-10-28T13:00:00.000Z",
    });

    expect(details).toEqual([
      { key: "draft:5:1:channel:7", remote: false },
      { key: "draft:5:1:channel:7", remote: true },
    ]);
    expect(readStored("draft:5:1:channel:7")).toEqual({
      html: "<div>There</div>",
      savedAt: "2026-10-28T13:00:00.000Z",
      channelId: 7,
      synced: true,
    });
    window.removeEventListener(DRAFTS_CHANGED_EVENT, changed);
  });

  it("marks a draft synced only while it holds the html that was sent", () => {
    writeDraft("draft:5:1:channel:7", "<div>Sent</div>");
    markDraftSynced("draft:5:1:channel:7", "<div>Typed since</div>", "2026-10-28T13:00:00.000Z");
    expect(readStored("draft:5:1:channel:7")?.synced).toBe(false);

    markDraftSynced("draft:5:1:channel:7", "<div>Sent</div>", "2026-10-28T13:00:00.000Z");
    expect(readStored("draft:5:1:channel:7")).toMatchObject({
      synced: true,
      savedAt: "2026-10-28T13:00:00.000Z",
    });
    // Typing again makes it unsynced
    writeDraft("draft:5:1:channel:7", "<div>More</div>");
    expect(readStored("draft:5:1:channel:7")?.synced).toBe(false);
  });

  it("previews the text on one line", () => {
    expect(draftText("<div>Hello <strong>you</strong></div><div>there<br>again</div>")).toBe(
      "Hello you there again"
    );
  });
});
