/**
 * The sidebar's "Unreads only" filter and the order of Direct messages
 * (PCORE-818).
 */
import {
  bumpRisenUnread,
  keptByUnreadsOnly,
  sortDirectMessages,
} from "../../../app/javascript/react/lib/utils/sidebarFilters";

describe("keptByUnreadsOnly", () => {
  it("keeps a row with unread and drops a read one", () => {
    expect(keptByUnreadsOnly(3, { 3: 2, 4: 0 }, undefined)).toBe(true);
    expect(keptByUnreadsOnly(4, { 3: 2, 4: 0 }, undefined)).toBe(false);
    // No count yet is nothing unread
    expect(keptByUnreadsOnly(5, {}, undefined)).toBe(false);
  });

  it("keeps the open channel once it is read", () => {
    expect(keptByUnreadsOnly(4, { 4: 0 }, "4")).toBe(true);
    expect(keptByUnreadsOnly(4, { 4: 0 }, "40")).toBe(false);
  });
});

describe("sortDirectMessages", () => {
  // The server sends them newest message first
  const dms = [
    { id: 1, name: "zoe" },
    { id: 2, name: "Bea" },
    { id: 3, name: "ada" },
  ];

  it("keeps the server's order by recent activity", () => {
    expect(sortDirectMessages(dms, "recent").map((dm) => dm.id)).toEqual([1, 2, 3]);
  });

  it("puts DMs with new messages on top, latest first", () => {
    expect(
      sortDirectMessages(dms, "recent", { 3: 100, 2: 200 }).map((dm) => dm.id)
    ).toEqual([2, 3, 1]);
  });

  it("orders A–Z by name, ignoring case, whatever the activity", () => {
    expect(
      sortDirectMessages(dms, "alphabetical", { 1: 100 }).map((dm) => dm.name)
    ).toEqual(["ada", "Bea", "zoe"]);
  });

  it("leaves the list it was given alone", () => {
    sortDirectMessages(dms, "alphabetical");
    expect(dms.map((dm) => dm.id)).toEqual([1, 2, 3]);
  });
});

describe("bumpRisenUnread", () => {
  it("marks DMs whose unread count went up", () => {
    expect(bumpRisenUnread({}, { 1: 0, 2: 3 }, { 1: 1, 2: 3 }, [1, 2], 50)).toEqual({ 1: 50 });
  });

  it("ignores the first payload, counts going down and channels", () => {
    const bumped = { 1: 10 };
    // 2 had no count yet: the payload after loading, not a new message
    expect(bumpRisenUnread(bumped, {}, { 2: 4 }, [1, 2], 50)).toBe(bumped);
    expect(bumpRisenUnread(bumped, { 1: 2 }, { 1: 0 }, [1], 50)).toBe(bumped);
    // 9 is a channel, not a DM
    expect(bumpRisenUnread(bumped, { 9: 0 }, { 9: 1 }, [1], 50)).toBe(bumped);
  });
});
