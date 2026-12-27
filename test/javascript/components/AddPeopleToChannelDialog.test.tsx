/**
 * Add people: someone already picked shows as a chip and is left out of the
 * next search's suggestions, and the search field is named by its label.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import AddPeopleToChannelDialog from "../../../app/javascript/react/components/forms/AddPeopleToChannelDialog";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: {
    dmMembers: jest.fn(),
    members: jest.fn(),
    update: jest.fn(),
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe("AddPeopleToChannelDialog", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <MemoryRouter>
          <AddPeopleToChannelDialog
            showAddMembersDialog
            setShowAddMembersDialog={() => {}}
            createdChannelId={7}
            currentOrganizationId={1}
            onMembersAdded={() => {}}
          />
        </MemoryRouter>
      )
    );
    await flush();
    await flush();
  };

  const input = () =>
    document.querySelector('input[placeholder="Type a name…"]') as HTMLInputElement;

  const search = async (query: string) => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(input(), query);
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
  };

  const options = () =>
    Array.from(
      document.querySelectorAll('[aria-label="People and bots to add"] button')
    ) as HTMLButtonElement[];

  const optionNames = () =>
    options().map((o) => o.querySelector(".font-medium")!.textContent);

  beforeEach(() => {
    jest.clearAllMocks();
    // An owner sees emails, and searches them too
    (channelsService.dmMembers as jest.Mock).mockResolvedValue([
      { id: 2, name: "Bob Smith", email: "bob@example.com" },
      { id: 3, name: "Carol Jones", email: "carol@example.com" },
    ]);
    (channelsService.members as jest.Mock).mockResolvedValue([]);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("leaves someone already picked out of the next search", async () => {
    await render();
    await search("bob");
    act(() => options()[0].click());
    await flush();

    // bob@example.com contains "c", but Bob is already a chip
    await search("c");
    expect(optionNames()).toEqual(["Carol Jones"]);
    expect(document.querySelector('[aria-label="Remove Bob Smith"]')).not.toBeNull();
  });

  it("suggests someone again once their chip is removed", async () => {
    await render();
    await search("bob");
    act(() => options()[0].click());
    await flush();
    act(() =>
      (document.querySelector('[aria-label="Remove Bob Smith"]') as HTMLButtonElement).click()
    );
    await flush();

    await search("c");
    expect(optionNames()).toEqual(["Bob Smith", "Carol Jones"]);
  });

  it("names the search field by its label", async () => {
    await render();

    const label = Array.from(document.querySelectorAll("label")).find(
      (l) => l.textContent?.trim() === "Add People (optional)"
    )!;
    expect(label.htmlFor).toBe(input().id);
    expect(input().labels?.[0]).toBe(label);
  });
});
