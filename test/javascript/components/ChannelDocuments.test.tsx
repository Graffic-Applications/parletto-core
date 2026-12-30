/**
 * The channel's Docs tab: the list and New document, reading and editing
 * one document against a version, the 409 when someone saved first, the
 * reload hint from document_update, and the Messages | Docs tabs.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelDocumentPanel } from "../../../app/javascript/react/components/documents/ChannelDocumentPanel";
import { ChannelDocsPanel } from "../../../app/javascript/react/components/documents/ChannelDocsPanel";
import { ChannelViewTabs } from "../../../app/javascript/react/components/documents/ChannelViewTabs";
import { channelDocumentsService } from "../../../app/javascript/react/lib/services/channelDocuments";
import { ApiError } from "../../../app/javascript/react/lib/api";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import type { ChannelDocument } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channelDocuments", () => ({
  channelDocumentsService: {
    list: jest.fn(),
    create: jest.fn(),
    get: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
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

// Every mounted subscriber, as NotificationsContext calls each of them
const mockHandlers = new Set<(data: NotificationData) => void>();
const mockNotify = (data: NotificationData) =>
  mockHandlers.forEach((handler) => handler(data));
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => {
  const { useEffect } = jest.requireActual("react");
  return {
    useNotificationSubscription: (handler: (data: NotificationData) => void) => {
      mockHandlers.add(handler);
      useEffect(() => () => mockHandlers.delete(handler));
    },
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = channelDocumentsService.list as jest.Mock;
const create = channelDocumentsService.create as jest.Mock;
const get = channelDocumentsService.get as jest.Mock;
const save = channelDocumentsService.save as jest.Mock;

const doc = (overrides: Partial<ChannelDocument> = {}): ChannelDocument => ({
  id: 5,
  channel_id: 3,
  title: "Runbook",
  version: 2,
  body: '<div class="trix-content"><div>Runbook</div></div>',
  created_by: { id: 1, name: "Ada" },
  last_edited_by: { id: 1, name: "Ada" },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  can_delete: true,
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

describe("ChannelDocumentPanel", () => {
  let container: HTMLDivElement;
  let root: Root;

  const onBack = jest.fn();
  const render = async (props: { readOnly?: boolean; readOnlyNote?: string } = {}) => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <ChannelDocumentPanel
            channelId={3}
            documentId={5}
            organizationId={7}
            onBack={onBack}
            {...props}
          />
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

  it("shows the document's title, body and who last edited it, with a way back", async () => {
    get.mockResolvedValue({ success: true, document: doc() });

    await render();

    expect(get).toHaveBeenCalledWith(3, 5);
    expect(container.querySelector('[data-testid="document-title"]')?.textContent).toBe("Runbook");
    expect(container.querySelector('[data-testid="document-body"]')?.textContent).toBe("Runbook");
    expect(container.querySelector('[data-testid="document-last-edited"]')?.textContent).toMatch(
      /^Last edited by Ada, /
    );
    expect(button("Edit")).toBeTruthy();
    expect(button("History")).toBeTruthy();
    expect(button("Delete")).toBeTruthy();

    await click("All docs");
    expect(onBack).toHaveBeenCalled();
  });

  it("invites the first edit of an empty document, and hides Delete from those who can't", async () => {
    get.mockResolvedValue({ success: true, document: doc({ body: "", can_delete: false }) });

    await render();

    expect(container.textContent).toContain("Nothing here yet");
    expect(button("Delete")).toBeUndefined();
    expect(button("Edit")).toBeTruthy();
  });

  it("saves against the version the edit started from", async () => {
    get.mockResolvedValue({ success: true, document: doc() });
    save.mockResolvedValue({
      success: true,
      document: doc({
        version: 3,
        title: "Runbook v2",
        body: '<div class="trix-content"><div>New plan</div></div>',
      }),
    });
    await render();

    await click("Edit");
    const title = container.querySelector<HTMLInputElement>("#document-title-5")!;
    expect(title.value).toBe("Runbook");
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setValue.call(title, "Runbook v2");
      title.dispatchEvent(new Event("input", { bubbles: true }));
    });
    setEditorText("<div>New plan</div>");
    await click("Save");

    expect(save).toHaveBeenCalledWith(3, 5, { title: "Runbook v2", body: "<div>New plan</div>" }, 2);
    expect(container.querySelector('[data-testid="document-title"]')?.textContent).toBe("Runbook v2");
    expect(container.querySelector('[data-testid="document-body"]')?.textContent).toBe("New plan");
    expect(container.querySelector("textarea")).toBeNull();
  });

  it("on a 409 offers Reload, then shows the newer version and keeps the user's text to copy", async () => {
    get.mockResolvedValue({ success: true, document: doc() });
    const latest = doc({
      version: 3,
      body: '<div class="trix-content"><div>Theirs</div></div>',
      last_edited_by: { id: 2, name: "Grace" },
    });
    save.mockRejectedValue(
      new ApiError("Conflict", 409, { error: "Someone else saved", document: latest })
    );
    await render();

    await click("Edit");
    setEditorText("<div>Mine</div>");
    await click("Save");

    const alert = container.querySelector('[data-testid="document-conflict"]');
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert?.textContent).toContain("Grace saved this document while you were editing");
    expect(button("Copy my text")).toBeTruthy();

    await click("Reload");

    expect(container.querySelector('[data-testid="document-body"]')?.textContent).toBe("Theirs");
    expect(container.querySelector('[data-testid="document-last-edited"]')?.textContent).toContain(
      "Grace"
    );
    const copy = container.querySelector<HTMLTextAreaElement>("#document-unsaved-5");
    expect(copy?.value).toBe("Mine");
    expect(copy?.readOnly).toBe(true);
  });

  it("shows a reload hint when another member saves a newer version", async () => {
    get.mockResolvedValue({ success: true, document: doc() });
    await render();

    await act(async () => {
      mockNotify({ type: "document_update", channel_id: 3, document_id: 5, version: 2 });
      mockNotify({ type: "document_update", channel_id: 3, document_id: 6, version: 9 });
      mockNotify({ type: "document_update", channel_id: 4, document_id: 5, version: 9 });
    });
    expect(container.querySelector('[data-testid="document-update-hint"]')).toBeNull();

    await act(async () => {
      mockNotify({ type: "document_update", channel_id: 3, document_id: 5, version: 3 });
    });
    expect(container.querySelector('[data-testid="document-update-hint"]')).toBeTruthy();

    get.mockResolvedValue({
      success: true,
      document: doc({ version: 3, body: '<div class="trix-content"><div>Updated</div></div>' }),
    });
    await click("Reload");

    expect(container.querySelector('[data-testid="document-update-hint"]')).toBeNull();
    expect(container.querySelector('[data-testid="document-body"]')?.textContent).toBe("Updated");
  });

  it("says so when someone else deletes it, and offers no Edit", async () => {
    get.mockResolvedValue({ success: true, document: doc() });
    await render();

    await act(async () => {
      mockNotify({ type: "document_update", channel_id: 3, document_id: 5, version: 2, deleted: true });
    });

    expect(container.querySelector('[data-testid="document-deleted"]')?.textContent).toContain(
      "Someone deleted this document"
    );
    expect(button("Edit")).toBeUndefined();
  });

  it("is read-only in an archived channel", async () => {
    get.mockResolvedValue({ success: true, document: doc() });

    await render({
      readOnly: true,
      readOnlyNote: "This channel is archived, so its docs can't be edited.",
    });

    expect(button("Edit")).toBeUndefined();
    expect(button("Delete")).toBeUndefined();
    expect(container.textContent).toContain("so its docs can't be edited");
  });
});

describe("ChannelDocsPanel", () => {
  let container: HTMLDivElement;
  let root: Root;
  let openId: number | null;

  let createRequested = false;

  const Harness: React.FC<{ readOnly?: boolean; requested?: boolean }> = ({
    readOnly,
    requested = false,
  }) => {
    const [open, setOpen] = React.useState<number | null>(null);
    const [request, setRequest] = React.useState(requested);
    openId = open;
    createRequested = request;
    return (
      <ChannelDocsPanel
        channelId={3}
        organizationId={7}
        openDocumentId={open}
        onOpenDocument={setOpen}
        readOnly={readOnly}
        createRequested={request}
        onCreateRequestHandled={() => setRequest(false)}
      />
    );
  };

  const render = async (
    props: { readOnly?: boolean; requested?: boolean } = {}
  ) => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Harness {...props} />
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

  const rows = () =>
    Array.from(container.querySelectorAll('[aria-label="Channel docs"] li')).map(
      (row) => row.querySelector(".font-medium")?.textContent
    );

  it("lists the channel's documents, opens one and goes back to the list", async () => {
    list.mockResolvedValue({
      success: true,
      documents: [doc({ id: 5, title: "Runbook", body: undefined }), doc({ id: 6, title: "Notes", body: undefined })],
    });
    get.mockResolvedValue({ success: true, document: doc({ id: 6, title: "Notes" }) });
    await render();

    expect(rows()).toEqual(["Runbook", "Notes"]);
    expect(container.textContent).toContain("Last edited by Ada");

    const notes = Array.from(container.querySelectorAll("li button")).find((b) =>
      b.textContent?.startsWith("Notes")
    ) as HTMLButtonElement;
    await act(async () => notes.click());
    await flush();

    expect(openId).toBe(6);
    expect(get).toHaveBeenCalledWith(3, 6);
    expect(container.querySelector('[data-testid="document-title"]')?.textContent).toBe("Notes");

    await click("All docs");
    expect(openId).toBeNull();
    expect(rows()).toEqual(["Runbook", "Notes"]);
  });

  it("makes an Untitled document with New document and opens it in the editor, title first", async () => {
    list.mockResolvedValue({ success: true, documents: [] });
    // A later version by then: the title field keeps the one it opened with
    get.mockResolvedValue({ success: true, document: doc({ id: 9, title: "Renamed elsewhere" }) });
    create.mockResolvedValue({
      success: true,
      document: doc({ id: 9, title: "Untitled", version: 1, body: "" }),
    });
    await render();
    expect(container.textContent).toContain("Keep notes, plans and links");

    await click("New document");

    expect(create).toHaveBeenCalledWith(3, "Untitled");
    expect(openId).toBe(9);
    const title = container.querySelector<HTMLInputElement>("#document-title-9");
    expect(title?.value).toBe("Untitled");
    expect(document.activeElement).toBe(title);
    expect(container.querySelector('textarea[name="message[content]"]')).toBeTruthy();
  });

  // The composer's attach menu, Create → Document (PCORE-913)
  it("makes one at once when the composer asks, once", async () => {
    list.mockResolvedValue({ success: true, documents: [] });
    get.mockResolvedValue({ success: true, document: doc({ id: 9, title: "Untitled" }) });
    create.mockResolvedValue({
      success: true,
      document: doc({ id: 9, title: "Untitled", version: 1, body: "" }),
    });
    await render({ requested: true });
    await flush();

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(3, "Untitled");
    expect(createRequested).toBe(false);
    expect(openId).toBe(9);
    expect(container.querySelector<HTMLInputElement>("#document-title-9")?.value).toBe("Untitled");
  });

  it("makes none when the composer asks in a read-only channel", async () => {
    list.mockResolvedValue({ success: true, documents: [] });
    await render({ readOnly: true, requested: true });

    expect(create).not.toHaveBeenCalled();
    expect(createRequested).toBe(false);
  });

  it("refetches the list when a member changes one of this channel's documents", async () => {
    list.mockResolvedValue({ success: true, documents: [doc({ body: undefined })] });
    await render();
    expect(list).toHaveBeenCalledTimes(1);

    list.mockResolvedValue({
      success: true,
      documents: [doc({ body: undefined }), doc({ id: 7, title: "Bot report", body: undefined })],
    });
    await act(async () => {
      mockNotify({ type: "document_update", channel_id: 4, document_id: 8, version: 1 });
    });
    await flush();
    expect(list).toHaveBeenCalledTimes(1);

    await act(async () => {
      mockNotify({ type: "document_update", channel_id: 3, document_id: 7, version: 1 });
    });
    await flush();
    await flush();
    expect(rows()).toEqual(["Runbook", "Bot report"]);
  });

  it("has no New document when read-only", async () => {
    list.mockResolvedValue({ success: true, documents: [] });
    await render({ readOnly: true });

    expect(button("New document")).toBeUndefined();
    expect(container.textContent).toContain("This channel has no docs.");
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
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Messages", "Docs"]);
    expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    expect(tabs.map((tab) => tab.getAttribute("tabindex"))).toEqual(["0", "-1"]);

    await act(async () => {
      tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith("docs");

    await act(async () => {
      (tabs[0] as HTMLButtonElement).click();
    });
    expect(onChange).toHaveBeenLastCalledWith("messages");
  });

  it("in the header it has no row of its own: the tabs reach the header's border", async () => {
    await act(async () => {
      root.render(<ChannelViewTabs view="docs" onChange={jest.fn()} />);
    });
    const ownRow = container.querySelector('[role="tablist"]')!.className;
    expect(ownRow).toContain("border-b");

    await act(async () => {
      root.render(<ChannelViewTabs view="docs" onChange={jest.fn()} inHeader />);
    });
    const tablist = container.querySelector('[role="tablist"]')!;
    expect(tablist.className).not.toContain("border-b");
    expect(tablist.className).toContain("self-stretch");
    expect(tablist.querySelector('[aria-selected="true"]')!.textContent).toBe("Docs");
  });
});
