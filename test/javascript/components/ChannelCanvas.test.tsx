/**
 * The channel's Canvas tab: reading, editing against a version, the 409
 * when someone saved first, the reload hint from canvas_update, and the
 * Messages | Canvas tabs.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelCanvasPanel } from "../../../app/javascript/react/components/canvas/ChannelCanvasPanel";
import { ChannelViewTabs } from "../../../app/javascript/react/components/canvas/ChannelViewTabs";
import { channelCanvasService } from "../../../app/javascript/react/lib/services/channelCanvas";
import { ApiError } from "../../../app/javascript/react/lib/api";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import type { ChannelCanvas } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channelCanvas", () => ({
  channelCanvasService: {
    get: jest.fn(),
    save: jest.fn(),
    revisions: jest.fn(),
    revision: jest.fn(),
  },
}));

// A plain field in place of Trix: the panel reads the form's
// message[content] like it reads Trix's hidden input
jest.mock("../../../app/javascript/react/components/editor", () => ({
  TrixEditor: ({
    inputName,
    initialContent,
    ariaLabel,
  }: {
    inputName: string;
    initialContent?: string;
    ariaLabel?: string;
  }) => (
    <textarea
      name={inputName}
      aria-label={ariaLabel}
      defaultValue={initialContent}
    />
  ),
}));

let mockNotify: ((data: NotificationData) => void) | undefined;
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: NotificationData) => void) => {
    mockNotify = handler;
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const get = channelCanvasService.get as jest.Mock;
const save = channelCanvasService.save as jest.Mock;

const canvas = (overrides: Partial<ChannelCanvas> = {}): ChannelCanvas => ({
  channel_id: 3,
  version: 2,
  body: '<div class="trix-content"><div>Runbook</div></div>',
  last_edited_by: { id: 1, name: "Ada" },
  updated_at: new Date().toISOString(),
  ...overrides,
});

// Long enough for an animation frame: Save waits one for Trix to sync
const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

const button = (label: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === label
  );

const click = async (label: string) => {
  const target = button(label);
  if (!target) throw new Error(`No button ${label}`);
  await act(async () => {
    target.click();
  });
  await flush();
  await flush();
};

const setEditorText = (html: string) => {
  const field = document.querySelector<HTMLTextAreaElement>(
    'textarea[name="message[content]"]'
  )!;
  field.value = html;
};

describe("ChannelCanvasPanel", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (props: { readOnly?: boolean; readOnlyNote?: string } = {}) => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <ChannelCanvasPanel channelId={3} organizationId={7} {...props} />
        </QueryClientProvider>
      );
    });
    await flush();
  };

  beforeEach(() => {
    jest.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the document and who last edited it", async () => {
    get.mockResolvedValue({ success: true, canvas: canvas() });

    await render();

    expect(container.querySelector('[data-testid="canvas-body"]')?.textContent).toBe("Runbook");
    expect(container.querySelector('[data-testid="canvas-last-edited"]')?.textContent).toMatch(
      /^Last edited by Ada, /
    );
    expect(button("Edit canvas")).toBeTruthy();
    expect(button("History")).toBeTruthy();
  });

  it("invites the first edit of an empty canvas, without a history", async () => {
    get.mockResolvedValue({
      success: true,
      canvas: canvas({ version: 0, body: "", last_edited_by: null, updated_at: null }),
    });

    await render();

    expect(container.textContent).toContain("No one has written in this canvas yet");
    expect(button("History")).toBeUndefined();
    expect(button("Edit canvas")).toBeTruthy();
  });

  it("saves against the version the edit started from", async () => {
    get.mockResolvedValue({ success: true, canvas: canvas() });
    save.mockResolvedValue({
      success: true,
      canvas: canvas({ version: 3, body: '<div class="trix-content"><div>New plan</div></div>' }),
    });
    await render();

    await click("Edit canvas");
    setEditorText("<div>New plan</div>");
    await click("Save");

    expect(save).toHaveBeenCalledWith(3, "<div>New plan</div>", 2);
    expect(container.querySelector('[data-testid="canvas-body"]')?.textContent).toBe("New plan");
    expect(container.querySelector("textarea")).toBeNull();
  });

  it("on a 409 offers Reload, then shows the newer version and keeps the user's text to copy", async () => {
    get.mockResolvedValue({ success: true, canvas: canvas() });
    const latest = canvas({
      version: 3,
      body: '<div class="trix-content"><div>Theirs</div></div>',
      last_edited_by: { id: 2, name: "Grace" },
    });
    save.mockRejectedValue(
      new ApiError("Conflict", 409, { error: "Someone else saved", canvas: latest })
    );
    await render();

    await click("Edit canvas");
    setEditorText("<div>Mine</div>");
    await click("Save");

    const alert = container.querySelector('[data-testid="canvas-conflict"]');
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert?.textContent).toContain("Grace saved this canvas while you were editing");
    expect(button("Copy my text")).toBeTruthy();

    await click("Reload");

    expect(container.querySelector('[data-testid="canvas-body"]')?.textContent).toBe("Theirs");
    expect(container.querySelector('[data-testid="canvas-last-edited"]')?.textContent).toContain(
      "Grace"
    );
    const copy = container.querySelector<HTMLTextAreaElement>("#canvas-unsaved-3");
    expect(copy?.value).toBe("Mine");
    expect(copy?.readOnly).toBe(true);
  });

  it("shows a reload hint when another member saves a newer version", async () => {
    get.mockResolvedValue({ success: true, canvas: canvas() });
    await render();

    await act(async () => {
      mockNotify?.({ type: "canvas_update", channel_id: 3, version: 2 });
      mockNotify?.({ type: "canvas_update", channel_id: 4, version: 9 });
    });
    expect(container.querySelector('[data-testid="canvas-update-hint"]')).toBeNull();

    await act(async () => {
      mockNotify?.({ type: "canvas_update", channel_id: 3, version: 3 });
    });
    expect(container.querySelector('[data-testid="canvas-update-hint"]')).toBeTruthy();

    get.mockResolvedValue({
      success: true,
      canvas: canvas({ version: 3, body: '<div class="trix-content"><div>Updated</div></div>' }),
    });
    await click("Reload");

    expect(container.querySelector('[data-testid="canvas-update-hint"]')).toBeNull();
    expect(container.querySelector('[data-testid="canvas-body"]')?.textContent).toBe("Updated");
  });

  it("is read-only in an archived channel", async () => {
    get.mockResolvedValue({ success: true, canvas: canvas() });

    await render({
      readOnly: true,
      readOnlyNote: "This channel is archived, so its canvas can't be edited.",
    });

    expect(button("Edit canvas")).toBeUndefined();
    expect(container.textContent).toContain("so its canvas can't be edited");
  });
});

describe("ChannelViewTabs", () => {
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
  });

  it("is a tablist with one tab stop, moved by the arrow keys", async () => {
    const onChange = jest.fn();
    await act(async () => {
      root.render(<ChannelViewTabs view="messages" onChange={onChange} />);
    });

    const tabs = Array.from(container.querySelectorAll('[role="tab"]'));
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Messages", "Canvas"]);
    expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    expect(tabs.map((tab) => tab.getAttribute("tabindex"))).toEqual(["0", "-1"]);

    await act(async () => {
      tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith("canvas");

    await act(async () => {
      (tabs[0] as HTMLButtonElement).click();
    });
    expect(onChange).toHaveBeenLastCalledWith("messages");
  });

  it("in the header it has no row of its own: the tabs reach the header's border", async () => {
    await act(async () => {
      root.render(<ChannelViewTabs view="canvas" onChange={jest.fn()} />);
    });
    const ownRow = container.querySelector('[role="tablist"]')!.className;
    expect(ownRow).toContain("border-b");

    await act(async () => {
      root.render(<ChannelViewTabs view="canvas" onChange={jest.fn()} inHeader />);
    });
    const tablist = container.querySelector('[role="tablist"]')!;
    expect(tablist.className).not.toContain("border-b");
    expect(tablist.className).toContain("self-stretch");
    expect(tablist.querySelector('[aria-selected="true"]')!.textContent).toBe("Canvas");
  });
});
