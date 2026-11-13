/**
 * PCORE-201: a green dot, with a text alternative, on members who are
 * connected right now. PresenceChannel feeds PresenceProvider; the members
 * dialog and user popover read it.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PresenceProvider } from "../../../app/javascript/react/contexts/PresenceContext";
import { ChannelMembersDialog } from "../../../app/javascript/react/components/dialogs/ChannelMembersDialog";
import { UserPopover } from "../../../app/javascript/react/components/ui/UserPopover";
import { OnlineDot } from "../../../app/javascript/react/components/ui/OnlineDot";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { UseActionCableOptions } from "../../../app/javascript/react/lib/hooks/useActionCable";
import { User } from "../../../app/javascript/react/types";
import { Subscription } from "@rails/actioncable";

const cable: { options?: UseActionCableOptions } = {};
jest.mock("../../../app/javascript/react/lib/hooks/useActionCable", () => ({
  useActionCable: (options: UseActionCableOptions) => {
    cable.options = options;
    return null;
  },
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { members: jest.fn(), checkExistingDM: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Me", email: "me@example.com" },
  }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const members = channelsService.members as jest.Mock;

const ana: User = {
  id: 2,
  name: "Ana",
  email: "ana@example.com",
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
};
const ben: User = { ...ana, id: 3, name: "Ben", email: "ben@example.com" };

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  cable.options = undefined;
  members.mockResolvedValue([ana, ben]);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const receive = (data: unknown) =>
  act(() => {
    cable.options!.onReceived!(data);
  });

const renderDialog = async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <PresenceProvider organizationId={7}>
          <ChannelMembersDialog isOpen onClose={() => {}} channelId={5} />
        </PresenceProvider>
      </QueryClientProvider>
    );
  });
  // Let the members query resolve
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

// The dialog renders in a portal on document.body
const row = (name: string) =>
  Array.from(document.body.querySelectorAll("li")).find((li) =>
    li.textContent?.includes(name)
  )!;

describe("OnlineDot", () => {
  it("says Online in text, not only in colour", () => {
    act(() => root.render(<OnlineDot />));

    const dot = container.firstElementChild as HTMLElement;
    expect(dot.className).toContain("bg-green-500");
    expect(dot.querySelector(".sr-only")?.textContent).toBe("Online");
  });
});

describe("presence in the channel members dialog", () => {
  it("subscribes to the organization's presence channel", async () => {
    await renderDialog();

    expect(cable.options?.channel).toBe("PresenceChannel");
    expect(cable.options?.params).toEqual({ organization_id: 7 });
  });

  it("shows a dot on members online, from the first list and then live updates", async () => {
    await renderDialog();
    expect(row("Ana").textContent).not.toContain("Online");

    receive({ type: "online", user_ids: [1, 2] });
    expect(row("Ana").textContent).toContain("Online");
    expect(row("Ben").textContent).not.toContain("Online");
    expect(row("Me (you)").textContent).toContain("Online");

    receive({ type: "presence", user_id: 3, online: true });
    receive({ type: "presence", user_id: 2, online: false });
    expect(row("Ana").textContent).not.toContain("Online");
    expect(row("Ben").textContent).toContain("Online");
  });

  it("drops every dot when the connection is lost", async () => {
    await renderDialog();
    receive({ type: "online", user_ids: [2] });

    act(() => cable.options!.onDisconnected!());

    expect(row("Ana").textContent).not.toContain("Online");
  });
});

describe("presence in the user popover", () => {
  const renderPopover = () =>
    act(() => {
      root.render(
        <MemoryRouter>
          <PresenceProvider organizationId={7}>
            <UserPopover user={ana}>
              <span>Ana</span>
            </UserPopover>
          </PresenceProvider>
        </MemoryRouter>
      );
    });

  const openPopover = () =>
    act(() => {
      container
        .querySelector("span")!
        .parentElement!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });

  it("shows the dot only while the user is online", () => {
    renderPopover();
    openPopover();
    expect(container.textContent).toContain("Send direct message");
    expect(container.textContent).not.toContain("Online");

    receive({ type: "online", user_ids: [2] });
    expect(container.textContent).toContain("Online");
  });
});

// PCORE-413: a page in the background stays online but tells the server, so
// Web Push reaches the phone instead of an in-app notification nobody sees
describe("reporting page visibility", () => {
  // setup.js makes it writable
  const doc = document as unknown as { visibilityState: string };

  beforeEach(() => {
    doc.visibilityState = "visible";
  });

  afterEach(() => {
    doc.visibilityState = "visible";
  });

  const changeVisibility = (state: DocumentVisibilityState) =>
    act(() => {
      doc.visibilityState = state;
      document.dispatchEvent(new Event("visibilitychange"));
    });

  const connect = () => {
    const perform = jest.fn();
    act(() =>
      cable.options!.onConnected!({ perform } as unknown as Subscription)
    );
    return perform;
  };

  const renderProvider = () =>
    act(() => root.render(<PresenceProvider organizationId={7}>{null}</PresenceProvider>));

  it("sends hidden and visible as the page goes to the background and back", () => {
    renderProvider();
    const perform = connect();
    expect(perform).not.toHaveBeenCalled();

    changeVisibility("hidden");
    expect(perform).toHaveBeenLastCalledWith("visibility", { visible: false });

    changeVisibility("visible");
    expect(perform).toHaveBeenLastCalledWith("visibility", { visible: true });
  });

  it("reports a page that connects while hidden", () => {
    doc.visibilityState = "hidden";
    renderProvider();

    expect(connect()).toHaveBeenCalledWith("visibility", { visible: false });
  });

  it("sends nothing while disconnected or once unmounted", () => {
    renderProvider();
    const perform = connect();

    act(() => cable.options!.onDisconnected!());
    changeVisibility("hidden");
    expect(perform).not.toHaveBeenCalled();

    const reconnected = connect();
    act(() => root.unmount());
    changeVisibility("visible");
    expect(reconnected).toHaveBeenCalledTimes(1);
    expect(reconnected).toHaveBeenCalledWith("visibility", { visible: false });
    root = createRoot(container);
  });
});
