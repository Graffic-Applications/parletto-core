import {
  clearUserRecentSearches,
  readRecentSearches,
  rememberSearch,
} from "../../../app/javascript/react/lib/utils/recentSearches";

describe("recentSearches", () => {
  beforeEach(() => window.localStorage.clear());

  it("keeps each user's searches apart, and sign-out drops only that user's", () => {
    rememberSearch(1, 7, "launch");
    rememberSearch(1, 8, "budget");
    rememberSearch(2, 7, "retro");
    window.localStorage.setItem("draft:1:7:channel:3", "{}");

    expect(readRecentSearches(2, 7)).toEqual(["retro"]);

    clearUserRecentSearches(1);

    expect(readRecentSearches(1, 7)).toEqual([]);
    expect(readRecentSearches(1, 8)).toEqual([]);
    expect(readRecentSearches(2, 7)).toEqual(["retro"]);
    expect(window.localStorage.getItem("draft:1:7:channel:3")).toBe("{}");
  });

  it("ignores text too broken to be a list", () => {
    window.localStorage.setItem("recentSearches:1:7", "{oops");
    expect(readRecentSearches(1, 7)).toEqual([]);
    window.localStorage.setItem("recentSearches:1:7", JSON.stringify(["ok", 3, null]));
    expect(readRecentSearches(1, 7)).toEqual(["ok"]);
  });
});
