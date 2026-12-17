/**
 * A long press opens the message action sheet only on a phone-width
 * layout, never on a link, image or control (those keep their native
 * menus), and never while text is selected.
 */
import {
  PHONE_LAYOUT_QUERY,
  longPressOpensSheet,
} from "../../../app/javascript/react/components/messages/Message";

describe("longPressOpensSheet", () => {
  let phone: boolean;
  let message: HTMLElement;
  const originalMatchMedia = window.matchMedia;

  const pressOn = (target: Element) => {
    const event = new Event("touchstart", { bubbles: true });
    Object.defineProperty(event, "target", { value: target });
    return event as unknown as TouchEvent;
  };

  beforeEach(() => {
    phone = true;
    window.matchMedia = jest.fn((query: string) => ({
      matches: query === PHONE_LAYOUT_QUERY && phone,
    })) as unknown as typeof window.matchMedia;
    message = document.createElement("article");
    message.innerHTML =
      '<div class="prose"><p id="text">Hello <a id="link" href="https://example.com"><strong id="in-link">there</strong></a></p>' +
      '<figure><img id="image" src="/x.png"></figure></div>' +
      '<button id="reaction"><span id="in-button">👍</span></button>';
    document.body.appendChild(message);
  });

  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    message.remove();
    window.matchMedia = originalMatchMedia;
  });

  const byId = (id: string) => document.getElementById(id)!;

  it("opens on the message text at phone width", () => {
    expect(longPressOpensSheet(pressOn(byId("text")))).toBe(true);
  });

  it("stays closed on a desktop-width layout", () => {
    phone = false;
    expect(longPressOpensSheet(pressOn(byId("text")))).toBe(false);
  });

  it("leaves links, images and buttons to their own long press", () => {
    for (const id of ["link", "in-link", "image", "reaction", "in-button"]) {
      expect(longPressOpensSheet(pressOn(byId(id)))).toBe(false);
    }
  });

  it("stays closed while text is selected", () => {
    const range = document.createRange();
    range.selectNodeContents(byId("text"));
    window.getSelection()!.addRange(range);

    expect(longPressOpensSheet(pressOn(byId("text")))).toBe(false);
  });
});
