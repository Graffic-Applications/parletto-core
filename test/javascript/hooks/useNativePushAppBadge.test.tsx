/**
 * The installed web app's icon badge (PCORE-726): useNativePush puts the
 * unread total on it with navigator.setAppBadge, as on the iOS app's icon,
 * clears it at 0 and when nobody is signed in, and signing out clears it.
 * Nothing in a browser without the Badging API, nor in the native shell.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { useNativePush } from "../../../app/javascript/react/lib/hooks/useNativePush";
import { setAppBadge } from "../../../app/javascript/react/lib/utils/appBadge";
import { setSigningOut } from "../../../app/javascript/react/lib/utils/signedOut";
import { inNativeShell } from "../../../app/javascript/react/lib/utils/nativeShell";

jest.mock("../../../app/javascript/react/lib/utils/nativeShell", () => ({
  inNativeShell: jest.fn(() => false),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Badge: React.FC<{ userId?: number; unreadTotal: number }> = ({ userId, unreadTotal }) => {
  useNativePush(userId, unreadTotal);
  return null;
};

let root: Root | null = null;

// Renders the hook with these values, or again with new ones
const renderBadge = (userId: number | undefined, unreadTotal: number) => {
  if (!root) root = createRoot(document.createElement("div"));
  const current = root;
  act(() =>
    current.render(
      <MemoryRouter>
        <Badge userId={userId} unreadTotal={unreadTotal} />
      </MemoryRouter>
    )
  );
};

const removeBadgingApi = () => {
  delete (navigator as unknown as Record<string, unknown>).setAppBadge;
  delete (navigator as unknown as Record<string, unknown>).clearAppBadge;
};

describe("installed web app badge", () => {
  let setBadge: jest.Mock;
  let clearBadge: jest.Mock;

  beforeEach(() => {
    setBadge = jest.fn(() => Promise.resolve());
    clearBadge = jest.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "setAppBadge", { value: setBadge, configurable: true });
    Object.defineProperty(navigator, "clearAppBadge", { value: clearBadge, configurable: true });
    (inNativeShell as jest.Mock).mockReturnValue(false);
    setSigningOut(false);
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    removeBadgingApi();
  });

  it("shows the unread total and follows it as it changes", () => {
    renderBadge(7, 3);
    expect(setBadge).toHaveBeenLastCalledWith(3);

    renderBadge(7, 5);
    expect(setBadge).toHaveBeenLastCalledWith(5);
    expect(clearBadge).not.toHaveBeenCalled();
  });

  it("clears the badge when the total reaches 0", () => {
    renderBadge(7, 2);
    renderBadge(7, 0);
    expect(clearBadge).toHaveBeenCalledTimes(1);
    expect(setBadge).toHaveBeenCalledTimes(1);
  });

  it("clears the badge when nobody is signed in", () => {
    renderBadge(undefined, 0);
    expect(clearBadge).toHaveBeenCalledTimes(1);
    expect(setBadge).not.toHaveBeenCalled();
  });

  it("clears the badge on signing out", () => {
    renderBadge(7, 4);
    clearBadge.mockClear();

    setSigningOut(true);
    expect(clearBadge).toHaveBeenCalledTimes(1);
  });

  it("swallows a refusal from the browser", async () => {
    setBadge.mockReturnValue(Promise.reject(new Error("NotAllowedError")));
    expect(() => setAppBadge(2)).not.toThrow();
    await Promise.resolve();
  });

  it("does nothing in a browser without the Badging API", () => {
    removeBadgingApi();
    expect(() => renderBadge(7, 3)).not.toThrow();
    expect(() => setSigningOut(true)).not.toThrow();
    expect(setBadge).not.toHaveBeenCalled();
  });

  it("leaves the iOS and Android apps' badge to their shell", () => {
    (inNativeShell as jest.Mock).mockReturnValue(true);
    setAppBadge(3);
    setAppBadge(0);
    expect(setBadge).not.toHaveBeenCalled();
    expect(clearBadge).not.toHaveBeenCalled();
  });
});
