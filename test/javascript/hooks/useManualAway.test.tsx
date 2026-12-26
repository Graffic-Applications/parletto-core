/**
 * Set yourself as away / active (PCORE-729): the user's presence_visible,
 * shared by /away, /active and the user menu.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { toast } from "sonner";
import { useManualAway } from "../../../app/javascript/react/lib/hooks/useManualAway";
import { usersService } from "../../../app/javascript/react/lib/services/users";

jest.mock("sonner", () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}));

let mockUser: { id: number; presence_visible?: boolean } = { id: 1 };
const mockSetUser = jest.fn();
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser, setUser: mockSetUser }),
}));

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { update: jest.fn() },
}));

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("useManualAway", () => {
  let container: HTMLDivElement;
  let root: Root;
  let hook: ReturnType<typeof useManualAway>;

  const Probe = () => {
    hook = useManualAway();
    return null;
  };

  const render = async () => {
    await act(async () => root.render(<Probe />));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => act(() => root.unmount()));

  it("is away only while presence_visible is off", async () => {
    mockUser = { id: 1 };
    await render();
    expect(hook.away).toBe(false);

    mockUser = { id: 1, presence_visible: true };
    await render();
    expect(hook.away).toBe(false);

    mockUser = { id: 1, presence_visible: false };
    await render();
    expect(hook.away).toBe(true);
  });

  it("toggles to away and updates the signed-in user from the answer", async () => {
    mockUser = { id: 1, presence_visible: true };
    const updated = { id: 1, presence_visible: false };
    (usersService.update as jest.Mock).mockResolvedValue({ user: updated });
    await render();

    await act(async () => hook.toggle());
    expect(usersService.update).toHaveBeenCalledWith({ presence_visible: false });
    expect(mockSetUser).toHaveBeenCalledWith(updated);
    expect(toast.success).toHaveBeenCalledWith(
      "You appear away: others no longer see when you're online",
    );
  });

  it("toggles back to active", async () => {
    mockUser = { id: 1, presence_visible: false };
    (usersService.update as jest.Mock).mockResolvedValue({
      user: { id: 1, presence_visible: true },
    });
    await render();

    await act(async () => hook.toggle());
    expect(usersService.update).toHaveBeenCalledWith({ presence_visible: true });
    expect(toast.success).toHaveBeenCalledWith("Others can see when you're online");
  });

  it("reports a failure and leaves the user as it was", async () => {
    mockUser = { id: 1, presence_visible: true };
    (usersService.update as jest.Mock).mockRejectedValue(new Error("offline"));
    await render();

    await act(async () => hook.toggle());
    expect(mockSetUser).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });
});
