/**
 * Parsing slash commands from the composer's text, and the
 * message changes for /shrug, /me and "//".
 */
import {
  attachmentMentionNames,
  matchingSlashCommands,
  meHtml,
  parseChannelArg,
  parseDndArgs,
  parseOpenArgs,
  parseRemindArgs,
  parseSlashCommand,
  parseStatusArgs,
  parseWhen,
  takePeople,
  SHRUG,
  shrugHtml,
  stripLeadingText,
  whoList,
  WHO_LIMIT,
} from "../../../app/javascript/react/lib/utils/slashCommands";

describe("parseSlashCommand", () => {
  // Trix's document string ends with a line break
  it("reads a known command and its arguments", () => {
    expect(parseSlashCommand("/shrug fine by me\n")).toEqual({
      type: "command",
      name: "shrug",
      args: "fine by me",
      prefixLength: 7,
    });
  });

  it("reads the command of a bot in the channel; built-ins come first", () => {
    expect(parseSlashCommand("/Deploy prod eu\n", ["deploy", "page-me"])).toEqual({
      type: "bot",
      name: "deploy",
      args: "prod eu",
    });
    expect(parseSlashCommand("/page-me\n", ["page-me"])).toEqual({
      type: "bot",
      name: "page-me",
      args: "",
    });
    expect(parseSlashCommand("/deploy prod\n")).toEqual({ type: "message" });
    expect(parseSlashCommand("/shrug ok\n", ["shrug"]).type).toBe("command");
  });

  it("reads a command without arguments", () => {
    expect(parseSlashCommand("/away\n")).toEqual({
      type: "command",
      name: "away",
      args: "",
      prefixLength: 5,
    });
  });

  it("ignores the case of the name", () => {
    expect(parseSlashCommand("/Topic Q4\n")).toMatchObject({
      type: "command",
      name: "topic",
      args: "Q4",
    });
  });

  it("counts a non-breaking space as part of the prefix", () => {
    expect(parseSlashCommand("/me  waves\n")).toMatchObject({
      name: "me",
      args: "waves",
      prefixLength: 5,
    });
  });

  it("leaves a line break after the name out of the prefix", () => {
    expect(parseSlashCommand("/shrug\nok\n")).toMatchObject({
      name: "shrug",
      args: "ok",
      prefixLength: 6,
    });
  });

  it("sends unknown commands and paths as typed", () => {
    expect(parseSlashCommand("/giphy cats\n")).toEqual({ type: "message" });
    expect(parseSlashCommand("/usr/local/bin\n")).toEqual({ type: "message" });
    expect(parseSlashCommand("/shrugging\n")).toEqual({ type: "message" });
  });

  it("only reads a command at the very start", () => {
    expect(parseSlashCommand(" /shrug\n")).toEqual({ type: "message" });
    expect(parseSlashCommand("hello /shrug\n")).toEqual({ type: "message" });
    expect(parseSlashCommand("/\n")).toEqual({ type: "message" });
  });

  it("treats // as a literal slash", () => {
    expect(parseSlashCommand("//shrug\n")).toEqual({ type: "escaped" });
  });
});

describe("matchingSlashCommands", () => {
  it("lists every command for a bare slash", () => {
    expect(matchingSlashCommands("").map((c) => c.name)).toEqual([
      "shrug",
      "me",
      "topic",
      "status",
      "away",
      "active",
      "remind",
      "dnd",
      "mute",
      "unmute",
      "leave",
      "join",
      "open",
      "invite",
      "msg",
      "dm",
      "search",
      "archive",
      "collapse",
      "expand",
      "who",
      "remove",
      "kick",
      "rename",
      "shortcuts",
      "prefs",
      "invite_people",
      "darkmode",
      "saved",
    ]);
  });

  it("keeps the commands starting with the query", () => {
    expect(matchingSlashCommands("S").map((c) => c.name)).toEqual([
      "shrug",
      "status",
      "search",
      "shortcuts",
      "saved",
    ]);
    expect(matchingSlashCommands("x")).toEqual([]);
    expect(matchingSlashCommands("invite_").map((c) => c.name)).toEqual([
      "invite_people",
    ]);
  });
});

describe("parseStatusArgs", () => {
  it("takes a leading emoji", () => {
    expect(parseStatusArgs("🌴 On holiday")).toEqual({
      clear: false,
      emoji: "🌴",
      text: "On holiday",
    });
    expect(parseStatusArgs("👨‍👩‍👧 Family day")).toMatchObject({
      emoji: "👨‍👩‍👧",
      text: "Family day",
    });
  });

  it("leaves the emoji out when the text starts with a word", () => {
    expect(parseStatusArgs("In a meeting")).toEqual({
      clear: false,
      emoji: null,
      text: "In a meeting",
    });
    expect(parseStatusArgs("2 meetings")).toMatchObject({ emoji: null });
  });

  it("reads clear", () => {
    expect(parseStatusArgs("clear")).toEqual({ clear: true });
    expect(parseStatusArgs(" Clear ")).toEqual({ clear: true });
  });

  it("gives empty text for an emoji alone", () => {
    expect(parseStatusArgs("🌴")).toEqual({
      clear: false,
      emoji: "🌴",
      text: "",
    });
  });
});

describe("message changes", () => {
  it("strips text across nodes and keeps the markup", () => {
    expect(stripLeadingText("<div><strong>/s</strong>hrug hi</div>", 7)).toBe(
      "<div><strong></strong>hi</div>"
    );
  });

  it("/shrug appends the shrug to the text", () => {
    expect(shrugHtml("<div>/shrug fine by me</div>", 7)).toBe(
      `<div>fine by me ${SHRUG}</div>`
    );
  });

  it("/shrug alone sends just the shrug", () => {
    expect(shrugHtml("<div>/shrug</div>", 6)).toBe(`<div>${SHRUG}</div>`);
  });

  it("/shrug keeps a mention and line breaks", () => {
    const html =
      '<div>/shrug ask <span class="mention">@Ana</span><br>later</div>';
    expect(shrugHtml(html, 7)).toBe(
      `<div>ask <span class="mention">@Ana</span><br>later ${SHRUG}</div>`
    );
  });

  it("/me sends an italic line starting with the author's name", () => {
    expect(meHtml("<div>/me is stepping out</div>", 4, "Ana")).toBe(
      "<div><em>Ana is stepping out</em></div>"
    );
  });

  it("/me escapes the name", () => {
    expect(meHtml("<div>/me waves</div>", 4, "<b>Ana</b>")).toBe(
      "<div><em>&lt;b&gt;Ana&lt;/b&gt; waves</em></div>"
    );
  });

  it("// drops the first slash", () => {
    expect(stripLeadingText("<div>//shrug is a command</div>", 1)).toBe(
      "<div>/shrug is a command</div>"
    );
  });
});

// Wednesday 30 December 2026, 10:15 in the browser's time zone
const NOW = new Date(2026, 11, 30, 10, 15);
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute);

describe("Slack's everyday commands", () => {
  it("are read with their arguments", () => {
    expect(parseSlashCommand("/remind me in 1 hour to stretch\n")).toMatchObject({
      type: "command",
      name: "remind",
      args: "me in 1 hour to stretch",
    });
    for (const name of [
      "dnd",
      "mute",
      "unmute",
      "leave",
      "join",
      "invite",
      "msg",
      "dm",
      "search",
      "archive",
      "collapse",
      "expand",
      "who",
      "remove",
      "kick",
      "rename",
      "shortcuts",
      "prefs",
      "invite_people",
      "darkmode",
      "saved",
    ]) {
      expect(parseSlashCommand(`/${name}\n`)).toMatchObject({
        type: "command",
        name,
      });
    }
    expect(parseSlashCommand("/msg \uFFFC hello\n")).toMatchObject({
      name: "msg",
      args: "\uFFFC hello",
    });
    expect(parseSlashCommand("/rename q1 launch\n")).toMatchObject({
      name: "rename",
      args: "q1 launch",
    });
    // Still escaped, and /giphy isn't one
    expect(parseSlashCommand("//remind me\n")).toEqual({ type: "escaped" });
    expect(parseSlashCommand("/giphy\n")).toEqual({ type: "message" });
  });
});

describe("parseWhen", () => {
  it("reads durations", () => {
    expect(parseWhen("in 20 minutes", NOW)).toEqual(at(30, 10, 35));
    expect(parseWhen("1 hour", NOW)).toEqual(at(30, 11, 15));
    expect(parseWhen("for 2h", NOW)).toEqual(at(30, 12, 15));
    expect(parseWhen("in an hour", NOW)).toEqual(at(30, 11, 15));
    expect(parseWhen("3 days", NOW)).toEqual(new Date(2027, 0, 2, 10, 15));
    expect(parseWhen("0 minutes", NOW)).toBeNull();
    expect(parseWhen("and", NOW)).toBeNull();
    expect(parseWhen("a constructor", NOW)).toBeNull();
  });

  it("reads clock times as the next one to come", () => {
    expect(parseWhen("at 3pm", NOW)).toEqual(at(30, 15));
    expect(parseWhen("at 3:30 p.m.", NOW)).toEqual(at(30, 15, 30));
    expect(parseWhen("until 15:45", NOW)).toEqual(at(30, 15, 45));
    // 3 AM is gone: 3 PM
    expect(parseWhen("at 3", NOW)).toEqual(at(30, 15));
    // 9 AM is gone, 9 PM is still to come
    expect(parseWhen("at 9", NOW)).toEqual(at(30, 21));
    // Both gone at 10:15 PM: tomorrow
    expect(parseWhen("at 9", at(30, 22, 15))).toEqual(at(31, 9));
    expect(parseWhen("at 9am", NOW)).toEqual(at(31, 9));
    expect(parseWhen("today at 9am", NOW)).toBeNull();
    expect(parseWhen("at 13pm", NOW)).toBeNull();
    expect(parseWhen("at 10:75", NOW)).toBeNull();
  });

  it("reads tomorrow, at 9 AM unless a time is given", () => {
    expect(parseWhen("tomorrow", NOW)).toEqual(at(31, 9));
    expect(parseWhen("tomorrow at 2pm", NOW)).toEqual(at(31, 14));
    expect(parseWhen("at 8 tomorrow", NOW)).toEqual(at(31, 8));
  });

  it("takes no bare number as a time", () => {
    expect(parseWhen("5", NOW)).toBeNull();
    expect(parseWhen("call Bo", NOW)).toBeNull();
  });
});

describe("parseRemindArgs", () => {
  it("reads [me] [when] to [text]", () => {
    expect(parseRemindArgs("me in 20 minutes to call Bo", NOW)).toEqual({
      for: "me",
      at: at(30, 10, 35),
      text: "call Bo",
    });
    expect(parseRemindArgs("tomorrow at 9 to go to the shop", NOW)).toEqual({
      for: "me",
      at: at(31, 9),
      text: "go to the shop",
    });
  });

  it("reads [me] to [text] [when]", () => {
    expect(parseRemindArgs("me to go to the shop tomorrow", NOW)).toEqual({
      for: "me",
      at: at(31, 9),
      text: "go to the shop",
    });
    expect(parseRemindArgs("me to call Bo at 3pm", NOW)).toEqual({
      for: "me",
      at: at(30, 15),
      text: "call Bo",
    });
  });

  it("reads [me] [when] [text]", () => {
    expect(parseRemindArgs("me tomorrow call Bo", NOW)).toEqual({
      for: "me",
      at: at(31, 9),
      text: "call Bo",
    });
  });

  it("leaves the time out when none is understood", () => {
    expect(parseRemindArgs("me to buy 5 apples", NOW)).toEqual({
      for: "me",
      at: null,
      text: "buy 5 apples",
    });
    expect(parseRemindArgs("", NOW)).toEqual({ for: "me", at: null, text: "" });
  });

  it("refuses a channel or someone else", () => {
    expect(parseRemindArgs("#general to stand up", NOW)).toEqual({
      for: "other",
      target: "#general",
    });
    expect(parseRemindArgs("@bo to stand up", NOW)).toMatchObject({
      for: "other",
    });
  });

  it("reads list in any case, with spaces around it", () => {
    expect(parseRemindArgs("list", NOW)).toEqual({ for: "list" });
    expect(parseRemindArgs("LIST", NOW)).toEqual({ for: "list" });
    expect(parseRemindArgs("list ", NOW)).toEqual({ for: "list" });
    expect(parseSlashCommand("/remind list ")).toMatchObject({
      name: "remind",
      args: "list",
    });
  });

  it("keeps list as a reminder's text when more follows", () => {
    expect(parseRemindArgs("me to list the bugs", NOW)).toMatchObject({
      for: "me",
      text: "list the bugs",
    });
    expect(parseRemindArgs("list the bugs tomorrow", NOW)).toMatchObject({
      for: "me",
      text: "list the bugs",
    });
  });
});

describe("parseDndArgs", () => {
  it("toggles, resumes or pauses until a time", () => {
    expect(parseDndArgs("", NOW)).toEqual({ type: "toggle" });
    expect(parseDndArgs(" OFF ", NOW)).toEqual({ type: "off" });
    expect(parseDndArgs("1 hour", NOW)).toEqual({
      type: "until",
      until: at(30, 11, 15),
    });
    expect(parseDndArgs("until tomorrow", NOW)).toEqual({
      type: "until",
      until: at(31, 9),
    });
    expect(parseDndArgs("for a while", NOW)).toEqual({ type: "invalid" });
  });
});

describe("parseChannelArg", () => {
  it("drops the # and quotes", () => {
    expect(parseChannelArg(" #design ")).toBe("design");
    expect(parseChannelArg("design")).toBe("design");
    expect(parseChannelArg('#"release planning"')).toBe("release planning");
    expect(parseChannelArg("")).toBe("");
  });
});

describe("parseOpenArgs", () => {
  it("reads a channel, with or without the #", () => {
    expect(parseOpenArgs(" #design ")).toEqual({
      type: "channel",
      name: "design",
    });
    expect(parseOpenArgs("design")).toEqual({ type: "channel", name: "design" });
    expect(parseOpenArgs('#"release planning"')).toEqual({
      type: "channel",
      name: "release planning",
    });
  });

  it("leaves people, typed or picked as a chip, to takePeople", () => {
    expect(parseOpenArgs("@bo")).toEqual({ type: "people" });
    expect(parseOpenArgs("\u00a0\uFFFC")).toEqual({ type: "people" });
  });

  it("is nothing when empty or just a #", () => {
    expect(parseOpenArgs("")).toEqual({ type: "none" });
    expect(parseOpenArgs("  ")).toEqual({ type: "none" });
    expect(parseOpenArgs("#")).toEqual({ type: "none" });
  });

  it("is parsed as a command", () => {
    expect(parseSlashCommand("/open #design\n")).toMatchObject({
      type: "command",
      name: "open",
      args: "#design",
    });
  });
});

describe("attachmentMentionNames", () => {
  it("names each attachment's person, null for a picture", () => {
    const chip = (name: string) =>
      `<figure data-trix-attachment="{}" data-trix-content-type="text/x-mention"><span class="mention">@${name}</span></figure>`;
    const contentOnly = `<figure data-trix-attachment='${JSON.stringify({
      contentType: "text/x-mention",
      content: '<span class="mention">@Cy Young</span>',
    })}'></figure>`;
    const picture = `<figure data-trix-attachment='{"contentType":"image/png"}'><img src="/a.png"></figure>`;
    expect(
      attachmentMentionNames(
        `<div>/invite ${chip("Bo Diaz")} ${picture} ${contentOnly}</div>`
      )
    ).toEqual(["Bo Diaz", null, "Cy Young"]);
  });
});

describe("takePeople", () => {
  const PEOPLE = [
    { id: 1, name: "Bo" },
    { id: 2, name: "Bo Diaz" },
    { id: 3, name: "Cy Young" },
    { id: 4, name: "Cy Twombly" },
  ];

  it("reads chips and typed names, the longest full name first", () => {
    expect(takePeople("\uFFFC @Bo Diaz, @bo hi there", ["Cy Young"], PEOPLE)).toEqual({
      found: [PEOPLE[2], PEOPLE[1], PEOPLE[0]],
      unknown: [],
      rest: "hi there",
    });
  });

  it("matches a name without spaces or a unique first name", () => {
    expect(takePeople("@cyyoung", [], PEOPLE).found).toEqual([PEOPLE[2]]);
    expect(
      takePeople("@dee", [], [...PEOPLE, { id: 5, name: "Dee Snider" }]).found
    ).toEqual([{ id: 5, name: "Dee Snider" }]);
    // Two people called Cy
    expect(takePeople("@cy", [], PEOPLE)).toEqual({
      found: [],
      unknown: ["@cy"],
      rest: "",
    });
  });

  it("stops at the first word that isn't a person", () => {
    expect(takePeople("hello @Bo", [], PEOPLE)).toEqual({
      found: [],
      unknown: [],
      rest: "hello @Bo",
    });
  });

  it("lists chips of people it doesn't know", () => {
    expect(takePeople("\uFFFC", ["Zed"], PEOPLE).unknown).toEqual(["Zed"]);
  });
});

describe("whoList", () => {
  it("names you first, then everyone else in order", () => {
    expect(whoList("Ana", ["Cy", "Bo Diaz"])).toBe("Ana (you), Bo Diaz and Cy");
    expect(whoList("Ana", [])).toBe("Ana (you)");
    expect(whoList(null, ["Bo"])).toBe("Bo");
  });

  it("stops at WHO_LIMIT names and counts the others", () => {
    const others = Array.from({ length: WHO_LIMIT + 1 }, (_, i) =>
      `P${String(i).padStart(2, "0")}`
    );
    const list = whoList("Ana", others);
    expect(list).toMatch(/^Ana \(you\), P00, /);
    expect(list).toMatch(/ and 2 others$/);
    expect(whoList(null, others)).toMatch(/P19 and 1 other$/);
  });
});
