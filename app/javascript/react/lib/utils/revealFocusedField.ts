import type { FocusEvent } from "react";

// For a form with a sticky Save bar on a phone. A field that is already
// partly on screen gets focus without the browser scrolling, so its lower
// part can stay under the bar. "nearest" scrolls just enough, and honors
// the scroller's scroll-padding-bottom (the bar's height).
export const revealFocusedField = (event: FocusEvent<HTMLElement>) => {
  event.target.scrollIntoView?.({ block: "nearest" });
};
