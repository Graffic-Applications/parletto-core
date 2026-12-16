/**
 * A bot's message buttons (PCORE-661): styles, clicking, "Ada chose
 * Approve" under them, live "button_update" notifications, and the buttons
 * showing under a message.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  MessageButtons,
  formatChoosers,
} from "../../../app/javascript/react/components/messages/MessageButtons";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { messageButtonsService } from "../../../app/javascript/react/lib/services/messageButtons";
import { ChannelPreviewContext } from "../../../app/javascript/react/contexts/ChannelPreviewContext";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import type {
  ButtonChoice,
  Message as MessageType,
  MessageButton,
} from "../../../app/javascript/react/types";

let notify: (data: NotificationData) => void = () => {};

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: NotificationData) => void) => {
    notify = handler;
  },
}));

jest.mock("../../../app/javascript/react/lib/services/messageButtons", () => ({
  messageButtonsService: { click: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: () => null,
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: () => null,
}));

jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const click = messageButtonsService.click as jest.Mock;

const BUTTONS: MessageButton[] = [
  { id: "approve", label: "Approve", style: "primary" },
  { id: "reject", label: "Reject", style: "danger" },
  { id: "later", label: "Later", style: "default" },
];

const choice = (buttonId: string, id: number, name: string): ButtonChoice => ({
  button_id: buttonId,
  user: { id, name },
  clicked_at: "2026-12-16T10:00:00Z",
});

describe("MessageButtons", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element);
    });
  };
  const renderButtons = (choices: ButtonChoice[] = [], readOnly = false) =>
    render(
      <ChannelPreviewContext.Provider value={readOnly}>
        <MessageButtons messageId={9} channelId={5} buttons={BUTTONS} choices={choices} currentUserId={1} />
      </ChannelPreviewContext.Provider>
    );
  const button = (id: string) =>
    container.querySelector<HTMLButtonElement>(`button[data-button-id='${id}']`)!;
  const lines = () => Array.from(container.querySelectorAll("li")).map((li) => li.textContent);

  beforeEach(() => {
    click.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows each button with its style", () => {
    renderButtons();

    expect(button("approve").textContent).toBe("Approve");
    expect(button("approve").className).toContain("bg-parletto-plum");
    expect(button("reject").className).toContain("bg-error");
    expect(button("later").className).toContain("bg-white");
    expect(button("approve").getAttribute("aria-pressed")).toBe("false");
    expect(lines()).toEqual([]);
  });

  it("says who chose what, the viewer as You, and marks the viewer's choice", () => {
    renderButtons([choice("approve", 2, "Bo"), choice("approve", 1, "Ada"), choice("reject", 3, "Cy")]);

    expect(lines()).toEqual(["You and Bo chose Approve", "Cy chose Reject"]);
    expect(button("approve").getAttribute("aria-pressed")).toBe("true");
    expect(button("reject").getAttribute("aria-pressed")).toBe("false");
  });

  it("shortens long lists of names", () => {
    expect(formatChoosers(["Ada"])).toBe("Ada");
    expect(formatChoosers(["Ada", "Bo"])).toBe("Ada and Bo");
    expect(formatChoosers(["Ada", "Bo", "Cy"])).toBe("Ada, Bo and Cy");
    expect(formatChoosers(["Ada", "Bo", "Cy", "Di", "Ed"])).toBe("Ada, Bo and 3 others");
  });

  it("clicks through the service and shows the answer", async () => {
    click.mockResolvedValue({
      success: true,
      message_id: 9,
      buttons: BUTTONS,
      button_choices: [choice("reject", 1, "Ada")],
    });
    renderButtons();

    await act(async () => {
      button("reject").click();
    });

    expect(click).toHaveBeenCalledWith(5, 9, "reject");
    expect(lines()).toEqual(["You chose Reject"]);
    expect(button("reject").getAttribute("aria-pressed")).toBe("true");
  });

  it("doesn't click the choice the viewer already made, nor in a previewed channel", async () => {
    renderButtons([choice("approve", 1, "Ada")]);
    await act(async () => {
      button("approve").click();
    });
    expect(click).not.toHaveBeenCalled();

    renderButtons([], true);
    expect(button("reject").disabled).toBe(true);
  });

  it("follows button_update for its own message only", () => {
    renderButtons();

    act(() => {
      notify({ type: "button_update", message_id: 8, button_choices: [choice("approve", 2, "Bo")] } as NotificationData);
    });
    expect(lines()).toEqual([]);

    act(() => {
      notify({
        type: "button_update",
        message_id: 9,
        buttons: BUTTONS,
        button_choices: [choice("approve", 2, "Bo")],
      } as NotificationData);
    });
    expect(lines()).toEqual(["Bo chose Approve"]);

    // The bot removed its buttons
    act(() => {
      notify({ type: "button_update", message_id: 9, buttons: null, button_choices: [] } as NotificationData);
    });
    expect(container.querySelector("[data-testid='message-buttons']")).toBeNull();
  });

  it("shows under a bot's message, and not under a deleted one", () => {
    const message = (extra: Partial<MessageType> = {}) =>
      ({
        id: 9,
        kind: "message",
        content: "<div>Deploy v2?</div>",
        user_id: 4,
        channel_id: 5,
        thread_root_id: null,
        created_at: "2026-12-16T10:00:00Z",
        updated_at: "2026-12-16T10:00:00Z",
        user: { id: 4, name: "Deploybot", bot: true },
        reactions: [],
        buttons: BUTTONS,
        button_choices: [choice("approve", 2, "Bo")],
        ...extra,
      }) as unknown as MessageType;

    render(<Message message={message()} />);
    expect(button("approve")).not.toBeNull();
    expect(container.textContent).toContain("Bo chose Approve");

    render(<Message message={message({ deleted: true })} />);
    expect(container.querySelector("[data-testid='message-buttons']")).toBeNull();
  });
});
