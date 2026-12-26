/**
 * The New DM picker lists you first, as "<Name> (you)", for a DM with
 * yourself (notes to self, PCORE-730). That DM is just you, so picking it
 * replaces the other recipients and picking someone else replaces it.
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
  useAuth: () => ({ user: { id: 1, name: "Ana" } }),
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

describe("NewDMPage: a DM with yourself", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (state?: { selectedUserId: number }) => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[{ pathname: "/organizations/1/dms/new", state }]}>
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
    const input = container.querySelector('input[placeholder="Type a name…"]') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(input, query);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
  };

  const pick = async (name: string) => {
    await search(name.slice(0, 3));
    const option = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(name)
    )!;
    act(() => option.click());
    await flush();
  };

  // The chips of the picked recipients, each with its × button
  const chips = () =>
    Array.from(container.querySelectorAll("span.inline-flex")).map((chip) =>
      chip.textContent?.replace("×", "")
    );

  beforeEach(() => {
    jest.clearAllMocks();
    (channelsService.dmMembers as jest.Mock).mockResolvedValue([
      { id: 2, name: "Bruno", bot: false },
      { id: 3, name: "Carla", bot: false },
    ]);
    (channelsService.checkExistingDM as jest.Mock).mockResolvedValue({ exists: false });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const options = () =>
    Array.from(
      container.querySelectorAll('[aria-label="People to message"] button')
    ).map((b) => b.textContent);

  it("lists you first as '<Name> (you)' as soon as the field has focus", async () => {
    await render();
    const input = container.querySelector('input[placeholder="Type a name…"]') as HTMLInputElement;
    act(() => input.focus());
    await flush();

    expect(options()).toEqual(["AAna (you)", "BBruno", "CCarla"]);
  });

  it("finds you by name and opens your own DM", async () => {
    await render();
    await pick("Ana (you)");

    expect(chips()).toEqual(["Ana (you)"]);
    expect(channelsService.checkExistingDM).toHaveBeenLastCalledWith([1]);
  });

  it("picking yourself replaces the people, and picking a person replaces you", async () => {
    await render();
    await pick("Bruno");
    await pick("Carla");
    expect(chips()).toEqual(["Bruno", "Carla"]);

    await pick("Ana (you)");
    expect(chips()).toEqual(["Ana (you)"]);

    await pick("Bruno");
    expect(chips()).toEqual(["Bruno"]);
  });
});
