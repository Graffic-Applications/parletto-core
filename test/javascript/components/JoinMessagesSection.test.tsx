/**
 * Settings → Details, for admins: "Post a message when members join or
 * leave, a channel is renamed, described or archived, or a message is pinned"
 * turns the "Bo joined #General" lines and the other channel event lines on
 * and off (PCORE-528, PCORE-531, PCORE-640).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { JoinMessagesSection, JOIN_MESSAGES_LABEL } from "../../../app/javascript/react/components/forms/JoinMessagesSection";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { updateJoinMessagesEnabled: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const updateMock = organizationsService.updateJoinMessagesEnabled as jest.Mock;

describe("JoinMessagesSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    updateMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("is labelled and checked when on, and saves turning it off", async () => {
    updateMock.mockResolvedValue({ success: true, organization: { id: 7, join_messages_enabled: false } });
    act(() => root.render(<JoinMessagesSection organizationId={7} initialEnabled />));

    expect(container.textContent).toContain(JOIN_MESSAGES_LABEL);
    expect(JOIN_MESSAGES_LABEL).toBe(
      "Post a message when members join, leave or are removed, a channel is renamed, described or archived, or a message is pinned",
    );
    const checkbox = container.querySelector<HTMLInputElement>("input[type='checkbox']")!;
    expect(checkbox.checked).toBe(true);

    await act(async () => {
      checkbox.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(updateMock).toHaveBeenCalledWith(7, false);
    expect(checkbox.checked).toBe(false);
  });
});
