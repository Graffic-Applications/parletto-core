import { trixEditableHtml } from "../../../app/javascript/react/lib/utils/trixEditableHtml";

describe("trixEditableHtml", () => {
  it("unwraps Action Text's layout and drops the indentation between tags", () => {
    expect(
      trixEditableHtml(
        '<div class="trix-content">\n  <div>Runbook <strong>now</strong></div>\n</div>\n'
      )
    ).toBe("<div>Runbook <strong>now</strong></div>");
  });

  it("keeps spaces between inline tags and whitespace in code blocks", () => {
    expect(
      trixEditableHtml("<div><em>a</em> <strong>b</strong></div><pre>x\n\ny</pre>")
    ).toBe("<div><em>a</em> <strong>b</strong></div><pre>x\n\ny</pre>");
  });
});
