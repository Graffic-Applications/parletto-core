/**
 * PCORE-249: Settings → Details → Message retention. Keep forever is the
 * default; picking a period saves it right away, under a warning line.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageRetentionSection } from "../../../app/javascript/react/components/forms/MessageRetentionSection";
import { messageRetentionService } from "../../../app/javascript/react/lib/services/messageRetention";
import { toast } from "sonner";

jest.mock("../../../app/javascript/react/lib/services/messageRetention", () => ({
  messageRetentionService: { show: jest.fn(), update: jest.fn() },
}));

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const showMock = messageRetentionService.show as jest.Mock;
const updateMock = messageRetentionService.update as jest.Mock;

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("MessageRetentionSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    showMock.mockResolvedValue({ success: true, days: null, options: [30, 90, 365] });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  const render = async () => {
    await act(async () => {
      root.render(<MessageRetentionSection />);
    });
    await flush();
  };

  const select = () => container.querySelector("select#message-retention") as HTMLSelectElement;

  const choose = async (value: string) => {
    await act(async () => {
      select().value = value;
      select().dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();
  };

  it("starts on Keep forever with every period offered and the warning line", async () => {
    await render();

    expect(select().value).toBe("forever");
    expect(Array.from(select().options).map((o) => o.textContent)).toEqual([
      "Keep forever",
      "30 days",
      "90 days",
      "365 days",
    ]);
    expect(container.textContent).toContain("Messages older than this are deleted every night.");
    expect(container.textContent).toContain("pinned");
  });

  it("saves a period when picked, and forever as null", async () => {
    updateMock.mockResolvedValueOnce({ success: true, days: 90, options: [30, 90, 365] });
    await render();

    await choose("90");
    expect(updateMock).toHaveBeenCalledWith(90);
    expect(select().value).toBe("90");
    expect(toast.success).toHaveBeenCalledWith("Messages older than 90 days will be deleted");

    updateMock.mockResolvedValueOnce({ success: true, days: null, options: [30, 90, 365] });
    await choose("forever");
    expect(updateMock).toHaveBeenLastCalledWith(null);
    expect(select().value).toBe("forever");
  });

  it("keeps the saved period when saving fails", async () => {
    showMock.mockResolvedValue({ success: true, days: 365, options: [30, 90, 365] });
    updateMock.mockRejectedValueOnce(new Error("nope"));
    await render();

    await choose("30");
    expect(toast.error).toHaveBeenCalled();
    expect(select().value).toBe("365");
  });
});
