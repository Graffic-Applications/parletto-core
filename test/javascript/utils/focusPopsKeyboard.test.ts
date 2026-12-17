import { focusPopsKeyboard } from "../../../app/javascript/react/lib/utils/browser_detection";

const DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const ANDROID_APP_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 9 Pro Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36";

const setUserAgent = (value: string) =>
  Object.defineProperty(navigator, "userAgent", {
    value,
    configurable: true,
  });

const matching = (queries: string[]) =>
  jest.fn().mockImplementation((query: string) => ({
    matches: queries.includes(query),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));

describe("focusPopsKeyboard", () => {
  const originalUserAgent = navigator.userAgent;
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    setUserAgent(originalUserAgent);
    window.matchMedia = originalMatchMedia;
  });

  it("is false on a desktop with a mouse and a wide window", () => {
    setUserAgent(DESKTOP_UA);
    window.matchMedia = matching([]);
    expect(focusPopsKeyboard()).toBe(false);
  });

  it("is true in the Android app", () => {
    setUserAgent(ANDROID_APP_UA);
    window.matchMedia = matching([]);
    expect(focusPopsKeyboard()).toBe(true);
  });

  it("is true in a narrow window", () => {
    setUserAgent(DESKTOP_UA);
    window.matchMedia = matching(["(max-width: 768px)"]);
    expect(focusPopsKeyboard()).toBe(true);
  });

  it("is true on a wide touch screen with a desktop user agent (iPad)", () => {
    setUserAgent(DESKTOP_UA);
    window.matchMedia = matching(["(pointer: coarse)"]);
    expect(focusPopsKeyboard()).toBe(true);
  });
});
