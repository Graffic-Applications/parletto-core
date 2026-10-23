/**
 * PCORE-117: the first message of a brand-new DM was saved without its last
 * character. Trix updates its document on `beforeinput` but only writes the
 * hidden input on the next animation frame, so an Enter pressed right after
 * the last keystroke read the stale value. The send must wait for that sync.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NewDMPage } from "../../../app/javascript/react/components/pages/NewDMPage";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";

jest.mock("sonner", () => ({
  toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: {
    dmMembers: jest.fn(),
    checkExistingDM: jest.fn(),
    createDM: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 1 } }),
}));

jest.mock("../../../app/javascript/react/components/messages/MessageList", () => ({
  MessageList: () => null,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageForm", () => ({
  MessageForm: () => null,
}));

// Stand-in for the Trix editor: a hidden input and a <trix-editor>, with the
// Enter-to-send callback captured so the test can "press Enter".
let pressEnter: (() => void) | undefined;
jest.mock("../../../app/javascript/react/components/editor", () => ({
  TrixEditor: (props: {
    inputId: string;
    inputName: string;
    onSubmit?: () => void;
  }) => {
    pressEnter = props.onSubmit;
    return (
      <div>
        <input type="hidden" name={props.inputName} id={props.inputId} />
        <trix-editor input={props.inputId} />
      </div>
    );
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe("NewDMPage first message", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    jest.clearAllMocks();
    pressEnter = undefined;
    (channelsService.dmMembers as jest.Mock).mockResolvedValue([
      { id: 2, name: "Bruno", email: "bruno@example.com" },
    ]);
    (channelsService.checkExistingDM as jest.Mock).mockResolvedValue({
      exists: false,
    });
    (channelsService.createDM as jest.Mock).mockResolvedValue({
      success: true,
      channel_id: 4,
    });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const client = new QueryClient();
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={[
              { pathname: "/organizations/1/dms/new", state: { selectedUserId: 2 } },
            ]}
          >
            <Routes>
              <Route path="/organizations/:organizationId/dms/new" element={<NewDMPage />} />
              <Route path="*" element={<div>channel</div>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      )
    );
    await flush();
    await flush();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  // Mimic Trix: the document already holds the full text, but the hidden
  // input still has the value from before the last keystroke until the next
  // animation frame.
  const typeLastKeystroke = () => {
    const editor = container.querySelector("trix-editor") as HTMLElement & {
      editor?: unknown;
    };
    const input = container.querySelector(
      'input[name="message[content]"]'
    ) as HTMLInputElement;
    editor.editor = {
      loadHTML: jest.fn(),
      getDocument: () => ({
        toString: () => "Hi Bruno, this is a DM\n",
        getAttachments: () => [],
      }),
    };
    input.value = "<div>Hi Bruno, this is a D</div>";
    requestAnimationFrame(() => {
      input.value = "<div>Hi Bruno, this is a DM</div>";
    });
  };

  it("sends the full text when Enter follows the last keystroke at once", async () => {
    expect(pressEnter).toBeDefined();

    typeLastKeystroke();
    await act(async () => {
      pressEnter!();
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(channelsService.createDM).toHaveBeenCalledTimes(1);
    expect(channelsService.createDM).toHaveBeenCalledWith({
      member_ids: [2],
      message: { content: "<div>Hi Bruno, this is a DM</div>" },
    });
  });

  it("sends once when Enter is pressed twice in quick succession", async () => {
    typeLastKeystroke();
    await act(async () => {
      pressEnter!();
      pressEnter!();
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(channelsService.createDM).toHaveBeenCalledTimes(1);
  });
});
