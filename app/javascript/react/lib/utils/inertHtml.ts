/**
 * Parse an HTML string into the body of a detached, inert document.
 *
 * A `div` made by the live document runs the markup it is given: an
 * `<img src onerror>` loads and fires its handler in the app's origin. A
 * DOMParser document has no browsing context, so it runs no scripts and loads
 * nothing. The doctype and `<body>` prefix make it parse like the old
 * `div.innerHTML` did: no quirks mode, and leading comments, `<meta>` and
 * `<style>` stay in the body instead of moving to a head. Its URL is the
 * page's, so relative hrefs still resolve against the app.
 */
export function parseHtmlInert(html: string): HTMLElement {
  return new DOMParser().parseFromString(
    `<!DOCTYPE html><body>${html}`,
    "text/html"
  ).body;
}
