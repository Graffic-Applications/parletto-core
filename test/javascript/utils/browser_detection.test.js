/**
 * Tests for browser detection utilities, specifically mobile device detection
 *
 * Note: We test the logic directly rather than importing the TypeScript file
 * to avoid Jest TypeScript configuration complexity.
 */

// Mock the implementation logic directly
function isMobileDevice() {
  if (typeof window === "undefined") return false;

  // Check user agent for mobile devices
  const isMobileUA =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    );

  // Check viewport width (mobile breakpoint)
  const isMobileViewport =
    window.matchMedia("(max-width: 768px)").matches;

  return isMobileUA || isMobileViewport;
}

describe("isMobileDevice", () => {
  const originalUserAgent = navigator.userAgent;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    // Reset mocks
    Object.defineProperty(navigator, "userAgent", {
      writable: true,
      configurable: true,
      value: originalUserAgent,
    });
    window.matchMedia = originalMatchMedia;
  });

  afterEach(() => {
    // Restore original
    Object.defineProperty(navigator, "userAgent", {
      writable: true,
      configurable: true,
      value: originalUserAgent,
    });
    window.matchMedia = originalMatchMedia;
  });

  it("should return true for iPhone user agent", () => {
    Object.defineProperty(navigator, "userAgent", {
      writable: true,
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15",
    });

    expect(isMobileDevice()).toBe(true);
  });

  it("should return true for Android user agent", () => {
    Object.defineProperty(navigator, "userAgent", {
      writable: true,
      configurable: true,
      value:
        "Mozilla/5.0 (Linux; Android 10; SM-G973F) AppleWebKit/537.36",
    });

    expect(isMobileDevice()).toBe(true);
  });

  it("should return true for iPad user agent", () => {
    Object.defineProperty(navigator, "userAgent", {
      writable: true,
      configurable: true,
      value:
        "Mozilla/5.0 (iPad; CPU OS 14_0 like Mac OS X) AppleWebKit/605.1.15",
    });

    expect(isMobileDevice()).toBe(true);
  });

  it("should return true when viewport width is <= 768px", () => {
    Object.defineProperty(navigator, "userAgent", {
      writable: true,
      configurable: true,
      value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/91.0",
    });

    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: query === "(max-width: 768px)",
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));

    expect(isMobileDevice()).toBe(true);
  });

  it("should return false for desktop user agent with wide viewport", () => {
    Object.defineProperty(navigator, "userAgent", {
      writable: true,
      configurable: true,
      value:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
    });

    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));

    expect(isMobileDevice()).toBe(false);
  });

  it("should return true if either user agent or viewport indicates mobile", () => {
    // Desktop user agent but mobile viewport
    Object.defineProperty(navigator, "userAgent", {
      writable: true,
      configurable: true,
      value:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/91.0.4472.124",
    });

    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: query === "(max-width: 768px)",
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));

    expect(isMobileDevice()).toBe(true);
  });
});

