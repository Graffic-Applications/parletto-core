/**
 * Building and removing in:/from: tokens in the search box.
 */
import {
  OPEN_MESSAGE_SEARCH_EVENT,
  openMessageSearch,
  removeSearchFilter,
  searchInChannelQuery,
  searchInConversationQuery,
} from "../../../app/javascript/react/lib/utils/messageSearchFilters";

describe("searchInChannelQuery", () => {
  it("prefixes the channel name, quoting a name with spaces", () => {
    expect(searchInChannelQuery("general")).toBe("in:#general ");
    expect(searchInChannelQuery("Release planning")).toBe('in:#"Release planning" ');
  });
});

describe("searchInConversationQuery", () => {
  it("names the channel, or the other person of a one-to-one DM", () => {
    expect(searchInConversationQuery({ name: "general", kind: "public_channel" })).toBe("in:#general ");
    expect(searchInConversationQuery({ name: "secret-room", kind: "private_channel" })).toBe("in:#secret-room ");
    expect(
      searchInConversationQuery({ name: "Ana Lee", kind: "direct_message", members: [{ name: "Ana Lee" }] })
    ).toBe('in:@"Ana Lee" ');
    expect(searchInConversationQuery({ name: "Bo", kind: "direct_message", members: [{ name: "Bo" }] })).toBe(
      "in:@Bo "
    );
  });

  it("leaves a group DM, or one without members, unfiltered", () => {
    expect(
      searchInConversationQuery({ name: "Ana, Bo", kind: "direct_message", members: [{ name: "Ana" }, { name: "Bo" }] })
    ).toBe("");
    expect(searchInConversationQuery({ name: "Ana", kind: "direct_message" })).toBe("");
  });
});

describe("removeSearchFilter", () => {
  it("takes out the token wherever it is", () => {
    expect(removeSearchFilter("in:general deploy", "in")).toBe("deploy");
    expect(removeSearchFilter("deploy in:#general notes", "in")).toBe("deploy notes");
    expect(removeSearchFilter("deploy from:ana", "from")).toBe("deploy");
  });

  it("handles quotes, case and repeats, and leaves the other filter alone", () => {
    expect(removeSearchFilter('IN:"release planning" from:ana x in:random', "in")).toBe("from:ana x");
  });

  it("leaves a filter-like word inside another word", () => {
    expect(removeSearchFilter("login:ana from:bo", "in")).toBe("login:ana from:bo");
  });
});

describe("removeSearchFilter, date, has: and in:@ filters", () => {
  it("takes out in:@ with quotes, dates and has:link", () => {
    expect(removeSearchFilter('in:@"ana l" deploy', "in")).toBe("deploy");
    expect(removeSearchFilter('in:#"release planning" deploy', "in")).toBe("deploy");
    expect(removeSearchFilter("after:2026-10-01 deploy before:2026-10-15", "after")).toBe("deploy before:2026-10-15");
    expect(removeSearchFilter("after:2026-10-01 deploy before:2026-10-15", "before")).toBe("after:2026-10-01 deploy");
  });

  it("only takes out has:link, has:file and has:image, since other has: values are text", () => {
    expect(removeSearchFilter('has:LINK deploy has:pizza has:"link"', "has")).toBe("deploy has:pizza");
    expect(removeSearchFilter('has:File deploy has:"image" has:files', "has")).toBe("deploy has:files");
  });

  it("takes out just the has: value given", () => {
    const query = "has:file deploy has:IMAGE has:link has:file";
    expect(removeSearchFilter(query, "has", "file")).toBe("deploy has:IMAGE has:link");
    expect(removeSearchFilter(query, "has", "image")).toBe("has:file deploy has:link has:file");
    expect(removeSearchFilter(query, "has", "link")).toBe("has:file deploy has:IMAGE has:file");
  });

  it("takes out on:, during:, is:thread, has:pin and has:reaction", () => {
    const query = 'on:2026-12-01 during:2026-12 IS:thread is:pinned has:pin has:"reaction" has:pins deploy';
    expect(removeSearchFilter(query, "on")).toBe(
      'during:2026-12 IS:thread is:pinned has:pin has:"reaction" has:pins deploy'
    );
    expect(removeSearchFilter(query, "during")).toBe(
      'on:2026-12-01 IS:thread is:pinned has:pin has:"reaction" has:pins deploy'
    );
    expect(removeSearchFilter(query, "is")).toBe(
      'on:2026-12-01 during:2026-12 is:pinned has:pin has:"reaction" has:pins deploy'
    );
    expect(removeSearchFilter(query, "has", "pin")).toBe(
      'on:2026-12-01 during:2026-12 IS:thread is:pinned has:"reaction" has:pins deploy'
    );
    expect(removeSearchFilter(query, "has", "reaction")).toBe(
      "on:2026-12-01 during:2026-12 IS:thread is:pinned has:pin has:pins deploy"
    );
  });
});

describe("openMessageSearch", () => {
  it("dispatches the query for the sidebar search", () => {
    const listener = jest.fn();
    window.addEventListener(OPEN_MESSAGE_SEARCH_EVENT, listener);
    openMessageSearch("in:general ");
    window.removeEventListener(OPEN_MESSAGE_SEARCH_EVENT, listener);

    expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual({ query: "in:general " });
  });
});
