/**
 * PCORE-350: the user group editor's member picker lists the organization's
 * active bots alongside people, with a BOT badge, and saves a picked bot like
 * a person.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { OrganizationSettingsGroupsPage } from "../../../app/javascript/react/components/pages/OrganizationSettingsGroupsPage";
import { userGroupsService } from "../../../app/javascript/react/lib/services/userGroups";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";
import { botsService } from "../../../app/javascript/react/lib/services/bots";

jest.mock("../../../app/javascript/react/lib/services/userGroups", () => ({
  userGroupsService: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    destroy: jest.fn(),
  },
}));
jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { getMembers: jest.fn() },
}));
jest.mock("../../../app/javascript/react/lib/services/bots", () => ({
  botsService: { list: jest.fn() },
}));
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 1 } }),
}));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe("OrganizationSettingsGroupsPage with bots", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    jest.clearAllMocks();
    (userGroupsService.list as jest.Mock).mockResolvedValue({
      user_groups: [
        { id: 5, handle: "ops", name: "Operations", member_ids: [2, 90], member_count: 2 },
      ],
    });
    (userGroupsService.update as jest.Mock).mockResolvedValue({ success: true });
    (organizationsService.getMembers as jest.Mock).mockResolvedValue({
      members: [
        { id: 2, name: "Sara", email: "sara@example.com", role: "member", joined_at: "" },
        { id: 3, name: "Bruno", email: "bruno@example.com", role: "member", joined_at: "" },
      ],
    });
    (botsService.list as jest.Mock).mockResolvedValue({
      bots: [{ id: 1, name: "Deploy bot", user_id: 90 }],
    });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <MemoryRouter initialEntries={["/organizations/1/settings/groups"]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/settings/groups"
              element={<OrganizationSettingsGroupsPage />}
            />
          </Routes>
        </MemoryRouter>
      )
    );
    await flush();
    await flush();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const rows = () =>
    Array.from(document.querySelectorAll('[aria-label="People and bots in the group"] label')) as HTMLLabelElement[];

  const openEditor = async () => {
    const edit = document.querySelector('button[aria-label="Edit @ops"]') as HTMLButtonElement;
    act(() => edit.click());
    await flush();
  };

  test("the group list names its bot member", () => {
    expect(container.textContent).toContain("2 members: Sara, Deploy bot");
  });

  test("the member picker lists the bot with a BOT badge, people without one", async () => {
    await openEditor();

    expect(rows().map((row) => row.textContent)).toEqual([
      "Brunobruno@example.com",
      "Deploy botBOT",
      "Sarasara@example.com",
    ]);
    const bot = rows()[1];
    expect(bot.querySelector('[data-testid="bot-badge"]')).not.toBeNull();
    expect((bot.querySelector("input") as HTMLInputElement).checked).toBe(true);
    expect(rows()[0].querySelector('[data-testid="bot-badge"]')).toBeNull();
  });

  test("a bot is saved as a member by its user id", async () => {
    await openEditor();
    // Unpick the bot and pick it again, with Bruno
    const bot = rows()[1].querySelector("input") as HTMLInputElement;
    act(() => bot.click());
    expect(bot.checked).toBe(false);
    act(() => bot.click());
    const bruno = rows()[0].querySelector("input") as HTMLInputElement;
    act(() => bruno.click());

    const form = document.querySelector('[role="dialog"] form') as HTMLFormElement;
    act(() => form.requestSubmit());
    await flush();

    const data = (userGroupsService.update as jest.Mock).mock.calls[0][1];
    expect(data.member_ids.sort()).toEqual([2, 3, 90]);
  });
});
