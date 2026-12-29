/**
 * Organization settings → Integrations → Outgoing webhooks lists
 * each webhook with its channels and last delivery, offers Enable for one
 * disabled by failures, and creates one for public channels only.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { OrganizationSettingsOutgoingWebhooksSection } from "../../../app/javascript/react/components/pages/OrganizationSettingsOutgoingWebhooksSection";
import { outgoingWebhooksService } from "../../../app/javascript/react/lib/services/outgoingWebhooks";
import { Channel, OutgoingWebhook } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/outgoingWebhooks", () => ({
  outgoingWebhooksService: {
    list: jest.fn(),
    create: jest.fn(),
    enable: jest.fn(),
    destroy: jest.fn(),
  },
}));

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const service = outgoingWebhooksService as unknown as Record<string, jest.Mock>;

const webhook = (id: number, overrides: Partial<OutgoingWebhook> = {}): OutgoingWebhook => ({
  id,
  name: `Hook ${id}`,
  url: "https://bot.example.com/parletto",
  channels: [{ id: 1, name: "deploys" }],
  trigger_words: [],
  created_by: { id: 1, name: "Ada" },
  created_at: "2026-11-01T10:00:00Z",
  last_status: null,
  last_delivered_at: null,
  last_error: null,
  last_error_at: null,
  consecutive_failures: 0,
  disabled_at: null,
  ...overrides,
});

const channel = (id: number, name: string, kind: Channel["kind"]): Channel => ({
  id,
  name,
  kind,
  organization_id: 7,
  archived: false,
  deleted: false,
  created_at: "2026-11-01T10:00:00Z",
  updated_at: "2026-11-01T10:00:00Z",
});

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("OrganizationSettingsOutgoingWebhooksSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  const render = async (channels: Channel[] = []) => {
    await act(async () => {
      root.render(<OrganizationSettingsOutgoingWebhooksSection channels={channels} />);
    });
    await flush();
  };

  const button = (label: string) =>
    Array.from(document.querySelectorAll("button")).find(
      (b) => b.getAttribute("aria-label") === label || b.textContent === label
    ) as HTMLButtonElement;

  it("lists webhooks with their channels, triggers and last delivery", async () => {
    service.list.mockResolvedValue({
      success: true,
      outgoing_webhooks: [
        webhook(1, { trigger_words: ["!deploy"], last_status: 200, last_delivered_at: "2026-11-01T11:00:00Z" }),
        webhook(2, { last_error: "HTTP 500", last_error_at: "2026-11-01T12:00:00Z", consecutive_failures: 1 }),
      ],
    });
    await render();

    expect(container.textContent).toContain(
      "Outgoing webhooks send new messages from public channels to your server"
    );
    const items = container.querySelectorAll("li");
    expect(items[0].textContent).toContain("#deploys");
    expect(items[0].textContent).toContain("triggers: !deploy");
    expect(items[0].textContent).toContain("(HTTP 200)");
    expect(items[1].textContent).toContain("every message");
    expect(items[1].textContent).toContain("HTTP 500");
    expect(button("Enable Hook 1")).toBeUndefined();
  });

  it("enables a webhook disabled after repeated failures", async () => {
    service.list.mockResolvedValue({
      success: true,
      outgoing_webhooks: [webhook(3, { disabled_at: "2026-11-01T12:00:00Z", consecutive_failures: 10 })],
    });
    service.enable.mockResolvedValue({ success: true, outgoing_webhook: webhook(3) });
    await render();

    expect(container.textContent).toContain("Disabled after repeated failures");
    await act(async () => button("Enable Hook 3").click());
    await flush();

    expect(service.enable).toHaveBeenCalledWith(3);
    expect(container.textContent).not.toContain("Disabled after repeated failures");
    expect(button("Enable Hook 3")).toBeUndefined();
  });

  it("creates one for the chosen public channels and shows its token once", async () => {
    service.list.mockResolvedValue({ success: true, outgoing_webhooks: [] });
    service.create.mockResolvedValue({ success: true, outgoing_webhook: webhook(4, { token: "secret-token" }) });
    await render([
      channel(1, "deploys", "public_channel"),
      channel(2, "secret", "private_channel"),
    ]);

    await act(async () => button("New outgoing webhook").click());
    await flush();

    const dialogText = document.body.textContent ?? "";
    expect(dialogText).toContain("#deploys");
    expect(dialogText).not.toContain("#secret");

    const setValue = (id: string, value: string) => {
      const input = document.getElementById(id) as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      act(() => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    setValue("outgoing-webhook-name", "Echo");
    setValue("outgoing-webhook-url", "https://bot.example.com/parletto");
    setValue("outgoing-webhook-trigger-words", "!deploy, status ,");
    const checkbox = document.querySelector("input[type='checkbox']") as HTMLInputElement;
    act(() => checkbox.click());
    // Document comment replies, kept as their event's trigger word
    const replies = Array.from(document.querySelectorAll("label")).find((label) =>
      label.textContent?.includes("Replies to comments")
    )!.querySelector("input") as HTMLInputElement;
    act(() => replies.click());

    await act(async () => button("Create outgoing webhook").click());
    await flush();

    expect(service.create).toHaveBeenCalledWith({
      name: "Echo",
      url: "https://bot.example.com/parletto",
      channel_ids: [1],
      trigger_words: ["!deploy", "status", "document.comment.replied"],
    });
    const token = document.querySelector("input[aria-label='Outgoing webhook token']") as HTMLInputElement;
    expect(token.value).toBe("secret-token");
  });
});
