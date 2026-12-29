/**
 * The iOS app's web view swipes back from the left edge itself, so the
 * page's own edge swipe (PCORE-867) stays off there, and only there.
 */
import { inIOSShell } from "../../../app/javascript/react/lib/utils/nativeShell";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const IPAD =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

describe("inIOSShell", () => {
  it("is true in the iPhone and iPad apps", () => {
    expect(inIOSShell(`${IPHONE} ParlettoApp/1.0`)).toBe(true);
    expect(inIOSShell(`${IPAD} ParlettoApp/1.0`)).toBe(true);
  });

  it("is false in the Android app and in browsers", () => {
    expect(inIOSShell(`${ANDROID} ParlettoApp/1.0`)).toBe(false);
    expect(inIOSShell(IPHONE)).toBe(false);
    expect(inIOSShell(ANDROID)).toBe(false);
  });
});
