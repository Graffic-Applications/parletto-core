/**
 * PCORE-257: dm_members sends other people's emails to organization owners
 * only. A member's picker gets names alone and searches by name; an owner's
 * still matches and shows emails.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NewDMPage } from "../../../app/javascript/react/components/pages/NewDMPage";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";

jest.mock("sonner", () => ({
  toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: {
    dmMembers: jest.fn(),
    checkExistingDM: jest.fn(),
    createDM: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 1 } }),
}));

jest.mock("../../../app/javascript/react/components/messages/MessageList", () => ({
  MessageList: () => null,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageForm", () => ({
  MessageForm: () => null,
}));

jest.mock("../../../app/javascript/react/components/editor", () => ({
  TrixEditor: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe("NewDMPage member search", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (members: Array<{ id: number; name: string; email?: string }>) => {
    (channelsService.dmMembers as jest.Mock).mockResolvedValue(members);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={["/organizations/1/dms/new"]}>
            <Routes>
              <Route path="/organizations/:organizationId/dms/new" element={<NewDMPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      )
    );
    await flush();
    await flush();
  };

  const search = async (query: string) => {
    const input = container.querySelector(
      'input[placeholder="Type a name…"]'
    ) as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!;
    act(() => {
      setValue.call(input, query);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (channelsService.checkExistingDM as jest.Mock).mockResolvedValue({ exists: false });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("finds members by name when the server sends no emails", async () => {
    await render([
      { id: 2, name: "Bruno" },
      { id: 3, name: "Carla" },
    ]);

    await search("bru");

    expect(container.textContent).toContain("Bruno");
    expect(container.textContent).not.toContain("Carla");
    expect(container.textContent).not.toContain("@");
  });

  it("still matches and shows emails for an owner", async () => {
    await render([
      { id: 2, name: "Bruno", email: "bruno@example.com" },
      { id: 3, name: "Carla", email: "carla@elsewhere.test" },
    ]);

    await search("elsewhere");

    expect(container.textContent).toContain("Carla");
    expect(container.textContent).toContain("carla@elsewhere.test");
    expect(container.textContent).not.toContain("Bruno");
  });
});
