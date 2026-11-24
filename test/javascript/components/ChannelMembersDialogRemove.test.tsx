/**
 * "Remove from channel" in the channel's Members dialog (PCORE-532): a
 * button per member for someone the server lets remove people (the
 * channel's can_remove_members), a "Remove Bo from #design?" confirmation,
 * then DELETE /api/v1/channels/:id/members/:user_id and a refetched list.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChannelMembersDialog } from "../../../app/javascript/react/components/dialogs/ChannelMembersDialog";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: {
    members: jest.fn(),
    removeMember: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada", email: "ada@example.com" } }),
}));

jest.mock("../../../app/javascript/react/contexts/PresenceContext", () => ({
  usePresence: () => ({ isOnline: () => false, statusFor: () => null }),
}));

jest.mock("sonner", () => ({
  toast: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe("ChannelMembersDialog Remove from channel", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  const render = async (canRemoveMembers: boolean) => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <ChannelMembersDialog
            isOpen
            onClose={() => {}}
            channelId={7}
            channelName="design"
            canRemoveMembers={canRemoveMembers}
          />
        </QueryClientProvider>
      )
    );
    await flush();
    await flush();
  };

  const removeButtons = () =>
    Array.from(
      document.querySelectorAll('button[aria-label^="Remove "][aria-label$=" from channel"]')
    ) as HTMLButtonElement[];

  const buttonNamed = (text: string) =>
    Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === text
    ) as HTMLButtonElement | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    // The endpoint lists everyone but the current user
    (channelsService.members as jest.Mock).mockResolvedValue([
      { id: 2, name: "Bo" },
      { id: 3, name: "Cy" },
    ]);
    (channelsService.removeMember as jest.Mock).mockResolvedValue({ success: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
  });

  it("shows a remove button for each other member, never for yourself", async () => {
    await render(true);

    expect(removeButtons().map((button) => button.getAttribute("aria-label"))).toEqual([
      "Remove Bo from channel",
      "Remove Cy from channel",
    ]);
  });

  it("shows none to someone who may not remove people", async () => {
    await render(false);

    expect(document.body.textContent).toContain("Bo");
    expect(removeButtons()).toHaveLength(0);
  });

  it("confirms, calls DELETE and refetches the members", async () => {
    await render(true);
    expect(channelsService.members).toHaveBeenCalledTimes(1);

    act(() => removeButtons()[0].click());
    await flush();
    expect(document.body.textContent).toContain("Remove Bo from #design?");
    expect(channelsService.removeMember).not.toHaveBeenCalled();

    (channelsService.members as jest.Mock).mockResolvedValue([{ id: 3, name: "Cy" }]);
    act(() => buttonNamed("Remove")!.click());
    await flush();
    await flush();

    expect(channelsService.removeMember).toHaveBeenCalledWith(7, 2);
    expect(channelsService.members).toHaveBeenCalledTimes(2);
    expect(toast.success).toHaveBeenCalledWith("Removed Bo from #design");
    expect(removeButtons().map((button) => button.getAttribute("aria-label"))).toEqual([
      "Remove Cy from channel",
    ]);
  });

  it("cancelling removes nobody", async () => {
    await render(true);

    act(() => removeButtons()[1].click());
    await flush();
    act(() => buttonNamed("Cancel")!.click());
    await flush();

    expect(channelsService.removeMember).not.toHaveBeenCalled();
  });

  it("shows the server's error when it refuses", async () => {
    (channelsService.removeMember as jest.Mock).mockRejectedValue({
      response: { status: 403, data: { error: "Permission denied" } },
    });
    await render(true);

    act(() => removeButtons()[0].click());
    await flush();
    act(() => buttonNamed("Remove")!.click());
    await flush();
    await flush();

    expect(toast.error).toHaveBeenCalled();
    expect(channelsService.members).toHaveBeenCalledTimes(1);
  });
});
