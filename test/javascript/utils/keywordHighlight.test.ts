/**
 * PCORE-253: the viewer's notification keywords are marked in message HTML,
 * whole words regardless of case, outside code, links and @mention chips.
 */
import {
  highlightKeywords,
  keywordPattern,
} from "../../../app/javascript/react/lib/utils/keywordHighlight";

const marks = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return Array.from(div.querySelectorAll("mark.keyword-highlight")).map(
    (mark) => mark.textContent
  );
};

describe("highlightKeywords", () => {
  it("marks each keyword as written, whatever the case", () => {
    const html = highlightKeywords("<div>Deploy then DEPLOY and Kim</div>", [
      "deploy",
      "kim",
    ]);

    expect(marks(html)).toEqual(["Deploy", "DEPLOY", "Kim"]);
    expect(html).toContain('<mark class="keyword-highlight">Deploy</mark> then');
  });

  it("only marks whole words", () => {
    const html = "<div>redeploy deploys deploy_bot déploy</div>";

    expect(highlightKeywords(html, ["deploy"])).toBe(html);
  });

  it("marks next to punctuation and in nested markup", () => {
    expect(
      marks(highlightKeywords("<div><strong>(deploy!)</strong></div>", ["deploy"]))
    ).toEqual(["deploy"]);
  });

  it("matches a keyword with spaces or regex characters literally", () => {
    expect(
      marks(highlightKeywords("<div>The v2.0 release, not v2x0</div>", ["v2.0 release", "v2.0"]))
    ).toEqual(["v2.0 release"]);
  });

  it("leaves code, links and mention chips alone", () => {
    const html =
      '<div><code>deploy</code><a href="/deploy">deploy</a><span class="mention">@Deploy Bot</span></div>';

    expect(highlightKeywords(html, ["deploy"])).toBe(html);
  });

  it("never touches attributes or injects markup", () => {
    const html = highlightKeywords('<div title="deploy">&lt;b&gt;deploy</div>', [
      "deploy",
    ]);

    expect(html).toContain('title="deploy"');
    expect(html).toContain("&lt;b&gt;<mark");
  });

  it("returns the HTML unchanged without keywords", () => {
    expect(highlightKeywords("<div>deploy</div>", [])).toBe("<div>deploy</div>");
    expect(highlightKeywords("<div>deploy</div>", undefined)).toBe("<div>deploy</div>");
    expect(keywordPattern(["  "])).toBeNull();
  });
});
