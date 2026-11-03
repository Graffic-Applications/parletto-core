/**
 * PCORE-259: the owner's welcome note is a dismissible card on the dashboard,
 * shown unasked once to people who join and again from ?welcome (the org menu).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelsIndexPage } from "../../../app/javascript/react/components/pages/ChannelsIndexPage";
import { SimpleMarkdown } from "../../../app/javascript/react/components/ui/SimpleMarkdown";
import { dashboardService } from "../../../app/javascript/react/lib/services/dashboard";

jest.mock("../../../app/javascript/react/lib/services/dashboard", () => ({
  dashboardService: { show: jest.fn(), dismissGetStarted: jest.fn(), dismissWelcomeMessage: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: () => {},
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const showMock = dashboardService.show as jest.Mock;
const dismissMock = dashboardService.dismissWelcomeMessage as jest.Mock;

const dashboard = (welcome: { text: string; unseen: boolean } | null) => ({
  unread_channels: [],
  recent_mentions: [],
  recent_threads: [],
  get_started: null,
  welcome_message: welcome,
});

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

let currentSearch = "";
const LocationProbe = () => {
  currentSearch = useLocation().search;
  return null;
};

describe("Welcome message card", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (path = "/organizations/7") => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[path]}>
            <ChannelsIndexPage />
            <LocationProbe />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();
  };

  const card = () => container.querySelector("[data-welcome-message]");

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    showMock.mockReset();
    dismissMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows an unseen message and dismisses it for good", async () => {
    showMock.mockResolvedValue(dashboard({ text: "Say hi in **#general**", unseen: true }));
    dismissMock.mockResolvedValue(undefined);
    await render();

    expect(card()?.textContent).toContain("A note from the Acme admins");
    expect(card()?.querySelector("strong")?.textContent).toBe("#general");

    const dismiss = container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss welcome message"]');
    await act(async () => dismiss?.click());
    await flush();

    expect(dismissMock).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();
  });

  it("stays hidden once seen, until reopened with ?welcome", async () => {
    showMock.mockResolvedValue(dashboard({ text: "Hello", unseen: false }));
    await render();
    expect(card()).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    await render("/organizations/7?welcome=1");
    expect(card()?.textContent).toContain("Hello");

    const dismiss = container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss welcome message"]');
    await act(async () => dismiss?.click());
    await flush();

    // Already dismissed on the server, so closing it only drops ?welcome
    expect(dismissMock).not.toHaveBeenCalled();
    expect(currentSearch).toBe("");
    expect(card()).toBeNull();
  });

  it("shows nothing when the organization has no message", async () => {
    showMock.mockResolvedValue(dashboard(null));
    await render("/organizations/7?welcome=1");
    expect(card()).toBeNull();
  });
});

describe("SimpleMarkdown", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => act(() => root.unmount()));

  it("renders paragraphs, lists, emphasis, code and safe links only", () => {
    act(() =>
      root.render(
        <SimpleMarkdown
          text={"Hi *there*\nline two\n\n- one\n- `two`\n\n[docs](https://example.com) [bad](javascript:alert(1)) <b>raw</b>"}
        />
      )
    );

    const paragraphs = container.querySelectorAll("p");
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0].querySelector("em")?.textContent).toBe("there");
    expect(paragraphs[0].querySelector("br")).not.toBeNull();
    expect(Array.from(container.querySelectorAll("li")).map((li) => li.textContent)).toEqual(["one", "two"]);
    expect(container.querySelector("li code")?.textContent).toBe("two");

    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("https://example.com");
    expect(paragraphs[1].textContent).toContain("[bad](javascript:alert(1))");
    expect(container.querySelector("b")).toBeNull();
    expect(paragraphs[1].textContent).toContain("<b>raw</b>");
  });
});
