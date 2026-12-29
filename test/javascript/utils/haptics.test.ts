/**
 * PCORE-859: a short haptic tick on the phone gestures. navigator.vibrate in
 * a browser, the Haptics plugin in the apps; nothing with the setting off
 * or motion reduced, and never an error.
 */
import {
  HAPTICS_STORAGE_KEY,
  hapticTick,
  readHapticsEnabled,
  writeHapticsEnabled,
} from "../../../app/javascript/react/lib/utils/haptics";
import { REDUCED_MOTION_STORAGE_KEY } from "../../../app/javascript/react/lib/utils/reducedMotion";

describe("hapticTick", () => {
  let vibrate: jest.Mock;
  let systemReduces: boolean;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    vibrate = jest.fn(() => true);
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    systemReduces = false;
    window.matchMedia = jest.fn(() => ({
      matches: systemReduces,
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    window.matchMedia = originalMatchMedia;
    window.localStorage.clear();
  });

  it("vibrates briefly in a browser, on by default", () => {
    expect(readHapticsEnabled()).toBe(true);
    hapticTick("select");
    expect(vibrate).toHaveBeenCalledWith(10);
  });

  it("does nothing with Haptic feedback off, and again when turned back on", () => {
    writeHapticsEnabled(false);
    expect(window.localStorage.getItem(HAPTICS_STORAGE_KEY)).toBe("off");
    hapticTick("impact");
    expect(vibrate).not.toHaveBeenCalled();

    writeHapticsEnabled(true);
    expect(window.localStorage.getItem(HAPTICS_STORAGE_KEY)).toBeNull();
    hapticTick("impact");
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it("does nothing while the device or the app reduces motion", () => {
    systemReduces = true;
    hapticTick("impact");
    systemReduces = false;
    window.localStorage.setItem(REDUCED_MOTION_STORAGE_KEY, "on");
    hapticTick("impact");
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("is a no-op without navigator.vibrate (iOS Safari)", () => {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    expect(() => hapticTick("select")).not.toThrow();
  });

  it("never throws, even when vibrate does", () => {
    vibrate.mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => hapticTick("select")).not.toThrow();
  });

  it("uses the apps' Haptics plugin when the shell has it", async () => {
    const nativePromise = jest.fn().mockRejectedValue(new Error("no"));
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      PluginHeaders: [{ name: "Haptics" }],
      nativePromise,
    };
    hapticTick("select");
    hapticTick("impact");
    // A rejected call is swallowed
    await Promise.resolve();

    expect(nativePromise).toHaveBeenCalledWith("Haptics", "impact", { style: "LIGHT" });
    expect(nativePromise).toHaveBeenCalledWith("Haptics", "impact", { style: "MEDIUM" });
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("falls back to vibrate in an app built before the plugin", () => {
    const nativePromise = jest.fn();
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      PluginHeaders: [{ name: "PushNotifications" }],
      nativePromise,
    };
    hapticTick("impact");
    expect(nativePromise).not.toHaveBeenCalled();
    expect(vibrate).toHaveBeenCalledTimes(1);
  });
});
