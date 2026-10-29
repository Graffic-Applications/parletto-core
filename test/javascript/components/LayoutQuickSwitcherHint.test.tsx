/**
 * PCORE-196: the sidebar's search link tells you about Ctrl/Cmd+K, with the
 * key each platform expects.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";

// The sidebar's Threads dot (PCORE-234)
jest.mock("../../../app/javascript/react/lib/services/threads", () => ({
  threadsService: {
    list: jest.fn().mockResolvedValue({ threads: [], page: 1, has_more: false }),
    unread: jest.fn().mockResolvedValue({ unread_threads: 0 }),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/savedMessages", () => ({
  savedMessagesService: {
    list: jest.fn().mockResolvedValue({ success: true, saved_messages: [], message_ids: [] }),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Org" }, loading: false }),
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ unreadCounts: {}, organizationCounts: {} }),
  useNotificationSubscription: () => {},
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({ data: [], isLoading: false }),
  useDirectMessages: () => ({ data: [], isLoading: false }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useUnreadIndicator", () => ({
  useUnreadIndicator: () => {},
}));

jest.mock("../../../app/javascript/react/components/layout/OrganizationsSidebar", () => ({
  OrganizationsSidebar: () => null,
}));

jest.mock("../../../app/javascript/react/components/search/MessageSearch", () => ({
  MessageSearch: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("sidebar search link shortcut hint", () => {
  let container: HTMLDivElement;
  let root: Root;
  const platform = jest.spyOn(navigator, "platform", "get");

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  afterAll(() => platform.mockRestore());

  const render = () => {
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={["/organizations/7/home"]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/*"
                element={
                  <Layout>
                    <span>page</span>
                  </Layout>
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    return document.querySelector<HTMLAnchorElement>('a[href="/organizations/7/channels/new"]')!;
  };

  it("shows ⌘K on a Mac", () => {
    platform.mockReturnValue("MacIntel");
    const link = render();

    expect(link.getAttribute("aria-label")).toBe("Search channels and direct messages (⌘K)");
    expect(link.getAttribute("title")).toBe("Search channels and direct messages (⌘K)");
    expect(link.getAttribute("aria-keyshortcuts")).toBe("Meta+K");
    const kbd = link.querySelector("kbd")!;
    expect(kbd.textContent).toBe("⌘K");
    expect(kbd.getAttribute("aria-hidden")).toBe("true");
    expect(kbd.className).toContain("hidden md:inline");
  });

  it("shows Ctrl K elsewhere", () => {
    platform.mockReturnValue("Win32");
    const link = render();

    expect(link.getAttribute("aria-label")).toBe("Search channels and direct messages (Ctrl+K)");
    expect(link.getAttribute("aria-keyshortcuts")).toBe("Control+K");
    expect(link.querySelector("kbd")!.textContent).toBe("Ctrl K");
    // The phone layout keeps its "Browse" word (PCORE-176)
    expect(link.textContent).toContain("Browse");
  });
});
