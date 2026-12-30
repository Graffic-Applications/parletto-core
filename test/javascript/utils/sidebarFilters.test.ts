/**
 * The sidebar's "Unreads only" filter and the order of its sections
 * (PCORE-818, PCORE-872).
 */
import {
  bumpRisenUnread,
  keptByUnreadsOnly,
  sortSidebarRows,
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

describe("sortSidebarRows", () => {
  const rows = [
    { id: 1, name: "zoe", last_message_at: "2026-12-29T10:00:00Z" },
    { id: 2, name: "Bea", last_message_at: "2026-12-29T09:00:00Z" },
    { id: 3, name: "ada", last_message_at: "2026-12-29T08:00:00Z" },
    { id: 4, name: "Cal", last_message_at: null },
  ];
  const ids = (sorted: { id: number }[]) => sorted.map((row) => row.id);

  it("orders by recent activity, newest message first, never-posted ones last", () => {
    expect(ids(sortSidebarRows(rows, "recent"))).toEqual([1, 2, 3, 4]);
  });

  it("puts rows with a message since loading on top, latest first", () => {
    const later = Date.parse("2026-12-29T11:00:00Z");
    expect(ids(sortSidebarRows(rows, "recent", { 3: later, 4: later + 1 }))).toEqual([
      4, 3, 1, 2,
    ]);
  });

  it("breaks ties in recent activity by name, ignoring case", () => {
    const tied = [
      { id: 5, name: "zed", last_message_at: "2026-12-29T10:00:00Z" },
      { id: 6, name: "Amy", last_message_at: "2026-12-29T10:00:00Z" },
      { id: 7, name: "bo", last_message_at: null },
      { id: 8, name: "Al", last_message_at: null },
    ];
    expect(sortSidebarRows(tied, "recent").map((row) => row.name)).toEqual([
      "Amy",
      "zed",
      "Al",
      "bo",
    ]);
  });

  it("orders A–Z by name, ignoring case, whatever the activity", () => {
    expect(
      sortSidebarRows(rows, "alphabetical", { 1: Date.now() }).map((row) => row.name)
    ).toEqual(["ada", "Bea", "Cal", "zoe"]);
  });

  it("leaves the list it was given alone", () => {
    sortSidebarRows(rows, "alphabetical");
    sortSidebarRows(rows, "recent");
    expect(ids(rows)).toEqual([1, 2, 3, 4]);
  });
});

describe("bumpRisenUnread", () => {
  it("marks rows whose unread count went up", () => {
    expect(bumpRisenUnread({}, { 1: 0, 2: 3 }, { 1: 1, 2: 3 }, [1, 2], 50)).toEqual({ 1: 50 });
  });

  it("ignores the first payload, counts going down and channels", () => {
    const bumped = { 1: 10 };
    // 2 had no count yet: the payload after loading, not a new message
    expect(bumpRisenUnread(bumped, {}, { 2: 4 }, [1, 2], 50)).toBe(bumped);
    expect(bumpRisenUnread(bumped, { 1: 2 }, { 1: 0 }, [1], 50)).toBe(bumped);
    // 9 isn't in the list
    expect(bumpRisenUnread(bumped, { 9: 0 }, { 9: 1 }, [1], 50)).toBe(bumped);
  });
});
