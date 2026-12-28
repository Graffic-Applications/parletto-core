/**
 * Channel names are unique per organization. When the server
 * refuses a name (422), the create form and the rename dialog show why.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelNewForm } from "../../../app/javascript/react/components/forms/ChannelNewForm";
import { RenameChannelDialog } from "../../../app/javascript/react/components/dialogs/RenameChannelDialog";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { ApiError } from "../../../app/javascript/react/lib/api";

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { search: jest.fn(), create: jest.fn(), update: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: jest.fn(),
}));

jest.mock("../../../app/javascript/react/components/forms/AddPeopleToChannelDialog", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const search = channelsService.search as jest.Mock;
const create = channelsService.create as jest.Mock;
const update = channelsService.update as jest.Mock;

const TAKEN = "Name is already used by another channel in this organization";
const takenError = () => new ApiError("Unprocessable Entity", 422, { errors: [TAKEN] });

// React tracks input values itself, so set them through the native setter.
const typeInto = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const button = (text: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === text
  ) as HTMLButtonElement | undefined;

const alertText = () => document.querySelector('[role="alert"]')?.textContent;

describe("channel name errors", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => {});
    search.mockReset().mockResolvedValue({ channels: [] });
    create.mockReset();
    update.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const render = (ui: React.ReactElement) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>{ui}</MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  const settleSearch = () =>
    act(async () => {
      jest.advanceTimersByTime(500);
      await Promise.resolve();
    });

  it("shows the server's reason under the create option, and clears it when the name changes", async () => {
    create.mockRejectedValue(takenError());
    render(<ChannelNewForm />);
    await settleSearch();

    const input = container.querySelector("input[type=text]") as HTMLInputElement;
    typeInto(input, "Secret Plans");
    await settleSearch();

    await act(async () => {
      button("Create")!.click();
    });

    expect(create).toHaveBeenCalledWith({ name: "Secret Plans", private: false });
    expect(alertText()).toBe(TAKEN);

    typeInto(input, "Secret Plans 2");
    expect(alertText()).toBeUndefined();
  });

  it("treats a search result that differs only in case or spacing as an exact match", async () => {
    search.mockResolvedValue({
      channels: [{ id: 1, name: "Release Planning", member_count: 2, is_member: true, archived: false }],
    });
    render(<ChannelNewForm />);
    typeInto(container.querySelector("input[type=text]") as HTMLInputElement, "release   planning");
    await settleSearch();

    expect(button("Create")).toBeUndefined();
  });

  it("shows the server's reason in the rename dialog", async () => {
    update.mockRejectedValue(takenError());
    render(
      <RenameChannelDialog
        isOpen
        onClose={jest.fn()}
        channelId={4}
        currentName="mine"
        onRenamed={jest.fn()}
      />
    );

    typeInto(document.getElementById("rename-channel-name") as HTMLInputElement, "Release Planning");
    await act(async () => {
      button("Rename")!.closest("form")!.requestSubmit();
    });

    expect(update).toHaveBeenCalledWith(4, { name: "Release Planning" });
    expect(alertText()).toBe(TAKEN);
  });
});
