/**
 * PCORE-260: the "Download my data" section of Settings → About Me.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { DownloadMyDataSection } from "../../../app/javascript/react/components/forms/DownloadMyDataSection";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("DownloadMyDataSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("links to the export as a download", () => {
    act(() => root.render(<DownloadMyDataSection />));

    const link = Array.from(container.querySelectorAll("a")).find(
      (a) => a.textContent === "Download my data"
    );
    expect(link).toBeDefined();
    expect(link!.getAttribute("href")).toBe("/user/settings/export");
    expect(link!.hasAttribute("download")).toBe(true);
    expect(container.textContent).toContain(
      "Other people's messages aren't included, and files are listed by name only."
    );
  });
});
