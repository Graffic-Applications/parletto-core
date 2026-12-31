/**
 * "Find members" in the channel's Members dialog (PCORE-534): typing narrows
 * the loaded list by name or email, the count says "x of y", an empty result
 * says so with the query, and clearing the field brings everyone back.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelMembersDialog } from "../../../app/javascript/react/components/dialogs/ChannelMembersDialog";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { isMobileDevice } from "../../../app/javascript/react/lib/utils/browser_detection";

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: {
    members: jest.fn(),
    removeMember: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/lib/utils/browser_detection", () => ({
  isMobileDevice: jest.fn(() => false),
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

describe("ChannelMembersDialog Find members", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  const dialog = (isOpen: boolean, canRemoveMembers: boolean) => (
    <QueryClientProvider client={queryClient}>
      <ChannelMembersDialog
        isOpen={isOpen}
        onClose={() => {}}
        channelId={7}
        channelName="design"
        canRemoveMembers={canRemoveMembers}
      />
    </QueryClientProvider>
  );

  const render = async (canRemoveMembers = true) => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => root.render(dialog(true, canRemoveMembers)));
    await flush();
    await flush();
  };

  const field = () =>
    document.querySelector('input[aria-label="Find members"]') as HTMLInputElement;

  const type = async (value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(field(), value);
      field().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
  };

  const rowNames = () =>
    Array.from(document.querySelectorAll('ul[aria-label="Channel members"] li span.truncate')).map(
      (span) => span.textContent
    );

  const removeButtons = () =>
    Array.from(
      document.querySelectorAll('button[aria-label^="Remove "][aria-label$=" from channel"]')
    ).map((button) => button.getAttribute("aria-label"));

  beforeEach(() => {
    jest.clearAllMocks();
    (isMobileDevice as jest.Mock).mockReturnValue(false);
    // The endpoint lists everyone but the current user
    (channelsService.members as jest.Mock).mockResolvedValue([
      { id: 2, name: "Bo", email: "bo@example.com" },
      { id: 3, name: "Cy", email: "cy@corp.test" },
      { id: 4, name: "Bob", guest: true },
    ]);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
  });

  it("narrows the rows by name, case-insensitively, and counts x of y", async () => {
    await render();
    expect(rowNames()).toEqual(["Ada (you)", "Bo", "Cy", "Bob"]);
    expect(document.body.textContent).toContain("4 members");

    await type("BO");

    expect(rowNames()).toEqual(["Bo", "Bob"]);
    expect(document.body.textContent).toContain("2 of 4 members");
  });

  it("shows a display name in place of the name and matches either", async () => {
    (channelsService.members as jest.Mock).mockResolvedValue([
      { id: 2, name: "Bo", display_name: "Bobby", email: "bo@example.com" },
      { id: 3, name: "Cy", display_name: null },
    ]);
    await render();
    expect(rowNames()).toEqual(["Ada (you)", "Bobby", "Cy"]);

    await type("bobby");
    expect(rowNames()).toEqual(["Bobby"]);
    await type("bo");
    expect(rowNames()).toEqual(["Bobby"]);
  });

  it("matches on email, your own row included", async () => {
    await render();

    await type("example.com");
    expect(rowNames()).toEqual(["Ada (you)", "Bo"]);
    expect(document.body.textContent).toContain("2 of 4 members");

    await type("ada");
    expect(rowNames()).toEqual(["Ada (you)"]);
  });

  it("keeps the Remove button on filtered rows for a remover", async () => {
    await render(true);

    await type("cy");

    expect(rowNames()).toEqual(["Cy"]);
    expect(removeButtons()).toEqual(["Remove Cy from channel"]);
  });

  it("shows no Remove button on filtered rows to a non-remover", async () => {
    await render(false);

    await type("cy");

    expect(rowNames()).toEqual(["Cy"]);
    expect(removeButtons()).toEqual([]);
  });

  it("says no one matches, then clearing restores the list", async () => {
    await render();

    await type("  zed ");
    expect(document.querySelector('ul[aria-label="Channel members"]')).toBeNull();
    expect(document.body.textContent).toContain('No one matches "zed"');
    expect(document.body.textContent).toContain("0 of 4 members");

    await type("");
    expect(rowNames()).toEqual(["Ada (you)", "Bo", "Cy", "Bob"]);
    expect(document.body.textContent).toContain("4 members");
    expect(document.body.textContent).not.toContain(" of 4");
  });

  it("starts clean when reopened", async () => {
    await render();
    await type("cy");

    act(() => root.render(dialog(false, true)));
    await flush();
    act(() => root.render(dialog(true, true)));
    await flush();

    expect(field().value).toBe("");
    expect(rowNames()).toEqual(["Ada (you)", "Bo", "Cy", "Bob"]);
  });

  it("focuses the field on desktop, not on phones", async () => {
    await render();
    expect(document.activeElement).toBe(field());
    act(() => root.unmount());
    container.remove();

    (isMobileDevice as jest.Mock).mockReturnValue(true);
    await render();
    expect(document.activeElement).not.toBe(field());
  });
});
