/**
 * Parsing slash commands from the composer's text, and the
 * message changes for /shrug, /me and "//".
 */
import {
  matchingSlashCommands,
  meHtml,
  parseSlashCommand,
  parseStatusArgs,
  SHRUG,
  shrugHtml,
  stripLeadingText,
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
    ]);
  });

  it("keeps the commands starting with the query", () => {
    expect(matchingSlashCommands("S").map((c) => c.name)).toEqual([
      "shrug",
      "status",
    ]);
    expect(matchingSlashCommands("x")).toEqual([]);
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
