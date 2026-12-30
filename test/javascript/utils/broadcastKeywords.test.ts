/**
 * PCORE-905: @channel and @here found as the server finds them, and the
 * channels where sending one asks first.
 */
import {
  broadcastToConfirm,
  findBroadcastKeyword,
} from "../../../app/javascript/react/lib/utils/broadcastKeywords";

const chip = (name: string) =>
  `<figure data-trix-attachment="{}" data-trix-content-type="text/x-mention" class="attachment attachment--content"><span class="mention">@${name}</span><figcaption class="attachment__caption"></figcaption></figure>`;

describe("findBroadcastKeyword", () => {
  it.each([
    ["<div>@channel hi</div>", "channel"],
    ["<div>hi @Here</div>", "here"],
    ["<div>@CHANNEL</div>", "channel"],
    ["<div>ping @here and @channel</div>", "channel"],
    ["<div>end of line @channel.</div>", "channel"],
    ["<div>a</div><div>@channel</div>", "channel"],
    ["<div>a<br>@here</div>", "here"],
    ["<div><strong>@channel</strong> now</div>", "channel"],
  ])("finds it in %s", (html, keyword) => {
    expect(findBroadcastKeyword(html)).toBe(keyword);
  });

  it.each([
    "<div>@channels</div>",
    "<div>@channel-ops</div>",
    "<div>@channel_ops</div>",
    "<div>user@channel.com</div>",
    "<div>@@channel</div>",
    "<div>.@here</div>",
    "<div>see <code>@channel</code></div>",
    "<pre>@here in a code block</pre>",
    "<div>no keyword</div>",
    "",
  ])("not in %s", (html) => {
    expect(findBroadcastKeyword(html)).toBeNull();
  });

  it("finds a picked @channel or @here chip", () => {
    expect(findBroadcastKeyword(`<div>${chip("channel")} hi</div>`)).toBe("channel");
    expect(findBroadcastKeyword(`<div>${chip("here")}</div>`)).toBe("here");
  });

  it("not a person whose name starts with the keyword", () => {
    expect(findBroadcastKeyword(`<div>${chip("Channel Team")} hi</div>`)).toBeNull();
  });

  it("finds a saved chip, as an action-text-attachment", () => {
    const html = `<div><action-text-attachment content-type="text/x-mention" content="&lt;span class=&quot;mention&quot;&gt;@here&lt;/span&gt;"></action-text-attachment></div>`;
    expect(findBroadcastKeyword(html)).toBe("here");
  });
});

describe("broadcastToConfirm", () => {
  const channel = (member_count?: number, kind = "public_channel") => ({
    name: "general",
    kind,
    member_count,
  });

  it("asks in a channel of more than five", () => {
    expect(broadcastToConfirm(channel(6), "<div>@channel hi</div>")).toBe("channel");
    expect(broadcastToConfirm(channel(40, "private_channel"), "<div>@here</div>")).toBe("here");
  });

  it("not in a channel of five or fewer", () => {
    expect(broadcastToConfirm(channel(5), "<div>@channel hi</div>")).toBeNull();
    expect(broadcastToConfirm(channel(3), "<div>@here hi</div>")).toBeNull();
  });

  it("not in a DM, which has no keywords", () => {
    expect(broadcastToConfirm(channel(8, "direct_message"), "<div>@channel</div>")).toBeNull();
    expect(broadcastToConfirm(channel(8, "dm"), "<div>@channel</div>")).toBeNull();
  });

  it("not without a member count or a channel", () => {
    expect(broadcastToConfirm(channel(undefined), "<div>@channel</div>")).toBeNull();
    expect(broadcastToConfirm(undefined, "<div>@channel</div>")).toBeNull();
  });

  it("not without a keyword", () => {
    expect(broadcastToConfirm(channel(50), "<div>hello all</div>")).toBeNull();
  });

  describe("an edit", () => {
    it("asks when it adds the keyword", () => {
      expect(broadcastToConfirm(channel(6), "<div>@channel hi</div>", "<div>hi</div>")).toBe(
        "channel"
      );
    });

    it("not when the message already had it", () => {
      expect(
        broadcastToConfirm(channel(6), "<div>@channel hi there</div>", "<div>@channel hi</div>")
      ).toBeNull();
      expect(
        broadcastToConfirm(channel(6), "<div>@here hi</div>", "<div>@channel hi</div>")
      ).toBeNull();
    });

    it("asks when @here becomes @channel", () => {
      expect(broadcastToConfirm(channel(6), "<div>@channel</div>", "<div>@here</div>")).toBe(
        "channel"
      );
    });
  });
});
