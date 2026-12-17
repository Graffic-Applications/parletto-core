/**
 * axe on the chat view's own parts (PCORE-648): the composer, a message's
 * hover bar with its More menu open, and the keyboard shortcuts dialog. No
 * serious or critical violations. The whole page, as the browser lays it
 * out, is checked by test/system/keyboard_navigation_test.rb.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { axe } from "jest-axe";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { KeyboardShortcutsDialog } from "../../../app/javascript/react/components/dialogs/KeyboardShortcutsDialog";
import type { Message } from "../../../app/javascript/react/types";
import { openMoreMenu } from "../support/messageMoreMenu";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Me", notification_keywords: [] } }),
}));

// Trix does not run in jsdom; the editor hooks are stubbed so the real
// TrixEditor markup renders (as in ComposerFocusOnOpen.test.tsx)
jest.mock("../../../app/javascript/react/lib/hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], intercept: undefined }),
}));

jest.mock("../../../app/javascript/react/lib/hooks", () => ({
  useSlashCommandAutocomplete: jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useSlashCommandAutocomplete"
  ).useSlashCommandAutocomplete,
  useTrixEditor: () => ({ editorRef: { current: null }, loadContent: jest.fn() }),
  useTrixToolbar: () => ({ actionsSlot: null }),
  useTrixFileUpload: () => ({
    isUploading: false,
    progress: 0,
    progressPosition: null,
    pendingUploads: 0,
  }),
  useTrixAutoResize: jest.fn(),
  useTrixMobileKeyboard: jest.fn(),
  useMentionAutocomplete: () => ({
    isOpen: false,
    filteredMembers: [],
    selectedIndex: 0,
    position: null,
    selectMember: jest.fn(),
  }),
  useTrixShortcuts: jest.fn(),
  useTrixMarkdownShortcuts: jest.fn(),
  useTrixRichContent: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useMessageSubmission", () => ({
  useMessageSubmission: () => ({ submitForm: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useDraft", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useDraft"),
  useDraft: () => ({ clearDraft: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useTypingIndicator", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useTypingIndicator"),
  useTypingIndicator: () => [],
}));

jest.mock("../../../app/javascript/react/lib/hooks/useScheduledMessages", () => ({
  useScheduledMessages: () => ({ scheduled: [], refresh: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/components/dialogs/CreatePollDialog", () => ({
  CreatePollDialog: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = {
  id: 12,
  content: "<div>Hello</div>",
  user_id: 1,
  channel_id: 3,
  thread_root_id: null,
  created_at: "2026-11-13T10:00:00Z",
  updated_at: "2026-11-13T10:00:00Z",
  reactions: [],
} as unknown as Message;

// Serious and critical only, as the ticket asks; listed so a failure says what
const seriousViolations = async (element: Element) => {
  const results = await axe(element);
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
};

describe("chat view accessibility (axe)", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) =>
    act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
            <Routes>
              <Route path="/organizations/:organizationId/channels/:id" element={element} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  it("the composer", async () => {
    await render(<MessageForm channelId={3} organizationId={7} />);
    expect(container.querySelector("trix-editor")).not.toBeNull();
    expect(await seriousViolations(container)).toEqual([]);
  });

  it("a message's hover bar, with More open", async () => {
    await render(
      <article aria-label="Message from Me">
        <p>Hello</p>
        <MessageContextMenu message={message} currentUserId={1} onEdit={jest.fn()} onMarkUnread={jest.fn()} />
      </article>
    );
    await openMoreMenu();
    expect(document.querySelector("[role='menu']")).not.toBeNull();
    expect(await seriousViolations(document.body)).toEqual([]);
  });

  it("the keyboard shortcuts dialog", async () => {
    await act(async () => {
      root.render(<KeyboardShortcutsDialog open onOpenChange={jest.fn()} />);
    });
    expect(document.querySelector("[role='dialog']")).not.toBeNull();
    expect(await seriousViolations(document.body)).toEqual([]);
  });
});
