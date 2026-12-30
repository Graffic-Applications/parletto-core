// The layout's Vite entry (vite_javascript_tag "react.tsx"): what it sets up
// before the app renders. The installed web app registers the service worker
// that receives shares from other apps, signed in or not (PCORE-886).

jest.mock("trix", () => ({}));
jest.mock("../../../app/javascript/react/App", () => ({
  __esModule: true,
  default: () => null,
}));

describe("entrypoints/react", () => {
  const register = jest.fn(() => Promise.resolve({}));
  const originalSecure = Object.getOwnPropertyDescriptor(
    window,
    "isSecureContext"
  );
  const originalMatchMedia = window.matchMedia;

  const loadEntry = (loggedIn: boolean) => {
    if (loggedIn) document.body.dataset.loggedIn = "true";
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require("../../../app/javascript/entrypoints/react");
    });
  };

  beforeEach(() => {
    register.mockClear();
    Object.defineProperty(window, "isSecureContext", {
      configurable: true,
      value: true,
    });
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { register },
    });
    window.matchMedia = jest.fn((query: string) => ({
      matches: query === "(display-mode: standalone)",
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    delete document.body.dataset.loggedIn;
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    if (originalSecure) {
      Object.defineProperty(window, "isSecureContext", originalSecure);
    } else {
      delete (window as { isSecureContext?: boolean }).isSecureContext;
    }
    window.matchMedia = originalMatchMedia;
  });

  it("registers the share worker in the installed app when signed out", () => {
    loadEntry(false);

    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith("/service-worker.js");
  });

  it("registers the one worker script for offline and shares when signed in", () => {
    loadEntry(true);

    // Same script, default scope: the browser keeps one registration
    expect(register).toHaveBeenCalledTimes(2);
    expect(register.mock.calls).toEqual([
      ["/service-worker.js"],
      ["/service-worker.js"],
    ]);
  });

  it("registers nothing in a browser tab when signed out", () => {
    (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
      matches: false,
      media: query,
    }));

    loadEntry(false);

    expect(register).not.toHaveBeenCalled();
  });
});
