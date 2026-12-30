/**
 * The worker keeps a signed-in page it serves. One it didn't (a sign-in
 * without a page load, the load that registers it) asks it to keep the app,
 * since the Android and iOS apps may not load another before going offline
 * (PCORE-892).
 */
import { registerOfflineShell } from "@/lib/utils/offlineShell";

type Listener = () => void;

function fakeServiceWorker({ controlled }: { controlled: boolean }) {
  const worker = { postMessage: jest.fn() };
  const listeners: Listener[] = [];
  const container = {
    controller: controlled ? worker : null,
    ready: Promise.resolve({}),
    register: jest.fn().mockResolvedValue({}),
    addEventListener: jest.fn((type: string, listener: Listener) => {
      if (type === "controllerchange") listeners.push(listener);
    }),
    // The worker claims the page
    claim() {
      container.controller = worker;
      listeners.splice(0).forEach((listener) => listener());
    },
  };
  Object.defineProperty(navigator, "serviceWorker", {
    value: container,
    configurable: true,
  });
  return { container, worker };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("registerOfflineShell", () => {
  let script: HTMLScriptElement;
  let splash: HTMLLinkElement;

  beforeEach(() => {
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    script = document.createElement("script");
    script.src = "/vite/assets/react-abc.js";
    document.head.appendChild(script);
    splash = document.createElement("link");
    splash.rel = "apple-touch-startup-image";
    splash.href = "/assets/startup/light-1.png";
    document.head.appendChild(splash);
  });

  afterEach(() => {
    script.remove();
    splash.remove();
    delete document.body.dataset.loggedIn;
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });

  it("after a sign-in on a signed-out page, asks the worker to keep the app once it controls the page", async () => {
    document.body.dataset.loggedIn = "false";
    const { container, worker } = fakeServiceWorker({ controlled: false });

    registerOfflineShell({ signedInHere: true });
    await settle();
    expect(container.register).toHaveBeenCalledWith("/service-worker.js");
    expect(worker.postMessage).not.toHaveBeenCalled();

    container.claim();
    await settle();

    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    const { type, assets } = worker.postMessage.mock.calls[0][0];
    expect(type).toBe("keep-offline-shell");
    expect(assets).toContain(`${window.location.origin}/vite/assets/react-abc.js`);
    // Not every link: the iOS startup images aren't the app
    expect(assets).not.toContain(`${window.location.origin}/assets/startup/light-1.png`);
  });

  it("after a sign-in on a page the worker already controls, asks too", async () => {
    document.body.dataset.loggedIn = "false";
    const { worker } = fakeServiceWorker({ controlled: true });

    registerOfflineShell({ signedInHere: true });
    await settle();

    expect(worker.postMessage).toHaveBeenCalledTimes(1);
  });

  it("on a signed-in page the worker served, only registers", async () => {
    document.body.dataset.loggedIn = "true";
    const { container, worker } = fakeServiceWorker({ controlled: true });

    registerOfflineShell();
    await settle();

    expect(container.register).toHaveBeenCalled();
    expect(worker.postMessage).not.toHaveBeenCalled();
  });

  it("on a signed-in page loaded before the worker, asks once it is claimed", async () => {
    document.body.dataset.loggedIn = "true";
    const { container, worker } = fakeServiceWorker({ controlled: false });

    registerOfflineShell();
    await settle();
    container.claim();
    await settle();

    expect(worker.postMessage).toHaveBeenCalledTimes(1);
  });

  it("does nothing on a signed-out page", async () => {
    document.body.dataset.loggedIn = "false";
    const { container } = fakeServiceWorker({ controlled: false });

    registerOfflineShell();
    await settle();

    expect(container.register).not.toHaveBeenCalled();
  });
});
