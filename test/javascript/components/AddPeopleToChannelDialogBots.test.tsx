/**
 * PCORE-347: Add people, after creating a channel or from its menu, lists the
 * organization's active bots alongside people, from the channel's addable
 * members, with a BOT badge. A bot is picked and added like a person.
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

describe("AddPeopleToChannelDialog with bots", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onMembersAdded = jest.fn();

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
            existingMemberIds={[2]}
            onMembersAdded={onMembersAdded}
          />
        </MemoryRouter>
      )
    );
    await flush();
    await flush();
  };

  const search = async (query: string) => {
    const input = document.querySelector('input[placeholder="Type a name…"]') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(input, query);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
  };

  const options = () =>
    Array.from(
      document.querySelectorAll('[aria-label="People and bots to add"] button')
    ) as HTMLButtonElement[];

  beforeEach(() => {
    jest.clearAllMocks();
    (channelsService.dmMembers as jest.Mock).mockResolvedValue([
      { id: 2, name: "Bruno" },
      { id: 3, name: "Sara" },
    ]);
    // The channel's members, then the addable people and bots outside it
    (channelsService.members as jest.Mock).mockResolvedValue([
      { id: 2, name: "Bruno", bot: false, guest: false },
      { id: 4, name: "Old bot", bot: true, guest: false },
      { id: 3, name: "Sara", bot: false, guest: false, addable: true },
      { id: 5, name: "Spar agent", bot: true, guest: false, addable: true },
    ]);
    (channelsService.update as jest.Mock).mockResolvedValue({ success: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("asks the channel for its addable members", async () => {
    await render();
    expect(channelsService.members).toHaveBeenCalledWith(7, { includeAddable: true });
  });

  it("lists an addable bot by name with a BOT badge, people without", async () => {
    await render();
    await search("s");

    // Each starts with its avatar initial
    expect(options().map((o) => o.textContent)).toEqual(["SSara", "SSpar agentBOT"]);
    expect(options()[0].querySelector('[data-testid="bot-badge"]')).toBeNull();
    expect(options()[1].querySelector('[data-testid="bot-badge"]')).not.toBeNull();
  });

  it("leaves out a bot already in the channel", async () => {
    await render();
    await search("bot");

    expect(options()).toEqual([]);
  });

  it("adds a picked bot like a person", async () => {
    await render();
    await search("spar");
    act(() => options()[0].click());
    await flush();

    const add = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Add People"
    )!;
    await act(async () => add.click());
    await flush();

    expect(channelsService.update).toHaveBeenCalledWith(7, { member_ids: [5] });
    expect(onMembersAdded).toHaveBeenCalled();
  });
});
