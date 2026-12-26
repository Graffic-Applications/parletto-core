import { openOwnLinksInPlace } from "../../../app/javascript/react/lib/utils/messageLinks";

// PCORE-779: a link to this server, like a message link, opens in the app
// rather than a new tab (a browser without the session in the phone apps)
describe("openOwnLinksInPlace", () => {
  const origin = window.location.origin;

  it("opens a link to this server in place, keeping its text", () => {
    const html = `<div>see <a href="${origin}/organizations/1/channels/2?message=3" target="_blank" rel="noopener noreferrer">${origin}/organizations/1/channels/2?message=3</a></div>`;
    const template = document.createElement("template");
    template.innerHTML = openOwnLinksInPlace(html);
    const link = template.content.querySelector("a")!;

    expect(link.getAttribute("href")).toBe("/organizations/1/channels/2?message=3");
    expect(link.hasAttribute("target")).toBe(false);
    expect(link.hasAttribute("rel")).toBe(false);
    expect(link.textContent).toBe(`${origin}/organizations/1/channels/2?message=3`);
  });

  it("leaves other sites' links and attachments in a new tab", () => {
    const html =
      `<a href="https://example.org/${encodeURIComponent(origin)}" target="_blank">out</a>` +
      `<figure class="attachment"><a href="${origin}/uploads/a.pdf" target="_blank">a.pdf</a></figure>`;

    expect(openOwnLinksInPlace(html)).toBe(html);
  });

  it("returns HTML without a link to this server unchanged", () => {
    const html = `<div>hi <a href="https://example.org" target="_blank">x</a></div>`;
    expect(openOwnLinksInPlace(html)).toBe(html);
  });
});
