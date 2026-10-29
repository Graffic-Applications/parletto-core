/**
 * PCORE-247: Organization settings → Default channels lists the public
 * channels with a checkbox each. General is always ticked and locked; ticking
 * another channel saves it as default.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { OrganizationSettingsDefaultChannelsPage } from "../../../app/javascript/react/components/pages/OrganizationSettingsDefaultChannelsPage";
import { defaultChannelsService } from "../../../app/javascript/react/lib/services/defaultChannels";
import { DefaultChannel } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/defaultChannels", () => ({
  defaultChannelsService: { list: jest.fn(), update: jest.fn() },
}));

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listMock = defaultChannelsService.list as jest.Mock;
const updateMock = defaultChannelsService.update as jest.Mock;

const channel = (id: number, name: string, overrides: Partial<DefaultChannel> = {}): DefaultChannel => ({
  id,
  name,
  description: null,
  general: false,
  default: false,
  ...overrides,
});

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("OrganizationSettingsDefaultChannelsPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    listMock.mockResolvedValue({
      success: true,
      channels: [
        channel(1, "General", { general: true, default: true }),
        channel(2, "design", { description: "Pixels" }),
      ],
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  const render = async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/settings/channels"]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/settings/channels"
              element={<OrganizationSettingsDefaultChannelsPage />}
            />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  const checkbox = (label: string) => {
    const item = Array.from(container.querySelectorAll("li")).find((li) =>
      li.textContent?.includes(label)
    );
    return item!.querySelector("input[type='checkbox']") as HTMLInputElement;
  };

  it("keeps General ticked and locked", async () => {
    await render();

    expect(container.textContent).toContain("People already here are not added.");
    expect(checkbox("#General").checked).toBe(true);
    expect(checkbox("#General").disabled).toBe(true);
    expect(container.textContent).toContain("Everyone joins General");
    expect(checkbox("#design").checked).toBe(false);
  });

  it("ticking a channel saves it as default", async () => {
    updateMock.mockResolvedValue({
      success: true,
      channel: channel(2, "design", { description: "Pixels", default: true }),
    });
    await render();

    await act(async () => { checkbox("#design").click(); });
    await flush();

    expect(updateMock).toHaveBeenCalledWith(2, true);
    expect(checkbox("#design").checked).toBe(true);
  });
});
