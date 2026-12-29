/**
 * PCORE-866: one-click reactions the user chooses (users.quick_reactions),
 * as Slack's "Show my custom set". The chosen ones come first on the
 * desktop hover bar and the phone's long-press sheet, in the user's skin
 * tone, recent emoji filling the rest; Settings → Appearance switches
 * between Most recent and My own and fills the slots from the emoji picker.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { UserSettingsAppearancePage } from "../../../app/javascript/react/components/pages/UserSettingsAppearancePage";
import { CustomEmojiProvider } from "../../../app/javascript/react/contexts/CustomEmojiContext";
import { useQuickReactions } from "../../../app/javascript/react/lib/hooks/useQuickReactions";
import { usersService } from "../../../app/javascript/react/lib/services/users";
import type { SkinTone } from "../../../app/javascript/react/lib/utils/skinTone";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

type PickerProps = {
  onEmojiClick?: (data: { emoji: string; isCustom?: boolean }) => void;
  customEmojis?: { id: string }[];
};
let mockPickerProps: PickerProps | null = null;
jest.mock("emoji-picker-react", () => {
  const actual = jest.requireActual("emoji-picker-react");
  return {
    ...actual,
    __esModule: true,
    default: (props: PickerProps) => {
      mockPickerProps = props;
      return <div data-testid="emoji-picker" />;
    },
  };
});

let mockUser: {
  id: number;
  name: string;
  skin_tone?: SkinTone;
  recent_emoji?: string[];
  quick_reactions?: string[] | null;
};
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => {
  const { useState } = jest.requireActual("react");
  return {
    useAuth: () => {
      const [user, setUser] = useState(mockUser);
      return { user, setUser };
    },
  };
});

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: {
    update: jest.fn(() => Promise.resolve({ user: {} })),
    recordRecentEmoji: jest.fn(() => Promise.resolve({ recent_emoji: [] })),
  },
}));

// This organization has :shipit:, not :parrot: (another organization's)
jest.mock("../../../app/javascript/react/lib/services/customEmojis", () => ({
  customEmojisService: {
    list: jest.fn(() =>
      Promise.resolve({ custom_emojis: [{ id: 1, name: "shipit", url: "/shipit.png" }] })
    ),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    reactionUsers: jest.fn(),
    addReaction: jest.fn(() => Promise.resolve({})),
    removeReaction: jest.fn(() => Promise.resolve({})),
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = {
  id: 12,
  content: "<div>Hello</div>",
  user_id: 2,
  channel_id: 3,
  thread_root_id: null,
  created_at: "2026-12-25T10:00:00Z",
  updated_at: "2026-12-25T10:00:00Z",
  reactions: [],
} as unknown as Message;

// emoji-picker-react indexes its emoji on a timer after it loads
beforeAll(() => new Promise((resolve) => setTimeout(resolve, 0)));

const Probe: React.FC<{ count: number }> = ({ count }) => (
  <output>{useQuickReactions(count).join(" ")}</output>
);

describe("quick reactions the user chose", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (element: React.ReactElement) => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <CustomEmojiProvider organizationId={7}>
            <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
              <Routes>
                <Route path="/organizations/:organizationId/channels/:id" element={element} />
              </Routes>
            </MemoryRouter>
          </CustomEmojiProvider>
        </QueryClientProvider>
      );
    });
    // The organization's custom emoji arrive
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  const probed = () => container.querySelector("output")!.textContent;

  beforeEach(() => {
    mockPickerProps = null;
    mockUser = { id: 1, name: "Me", recent_emoji: ["👋", "🎉"], quick_reactions: null };
    (usersService.update as jest.Mock).mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the most recent emoji when there is no set", async () => {
    await render(<Probe count={6} />);
    expect(probed()).toBe("👋 🎉 👍 ❤️ 😂");
  });

  it("puts the chosen set first, recent emoji filling the rest, each once", async () => {
    mockUser.quick_reactions = ["👀", "🎉"];
    await render(<Probe count={6} />);
    expect(probed()).toBe("👀 🎉 👋 👍 ❤️ 😂");
  });

  it("an empty set is the recent emoji", async () => {
    mockUser.quick_reactions = [];
    await render(<Probe count={3} />);
    expect(probed()).toBe("👋 🎉 👍");
  });

  it("leaves out a custom emoji this organization doesn't have", async () => {
    mockUser.quick_reactions = [":parrot:", ":shipit:", "👀"];
    await render(<Probe count={4} />);
    expect(probed()).toBe(":shipit: 👀 👋 🎉");
  });

  it("shows the set in the user's skin tone", async () => {
    mockUser.skin_tone = "1f3fd";
    mockUser.quick_reactions = ["👍", "👋🏿", "🎉"];
    await render(<Probe count={4} />);
    expect(probed()).toBe("👍🏽 👋🏽 🎉 ❤️");
  });

  it("goes first on the desktop bar and the phone's sheet", async () => {
    mockUser.quick_reactions = ["👀", "🎉"];
    await render(<MessageBottomSheet message={message} currentUserId={1} isOpen onClose={jest.fn()} />);
    const sheet = Array.from(
      document.querySelectorAll("[role='dialog'] button[aria-label^='React with ']")
    ).map((b) => b.textContent);
    expect(sheet).toEqual(["👀", "🎉", "👋", "👍", "❤️", "😂"]);

    await render(<MessageContextMenu message={message} currentUserId={1} />);
    const bar = Array.from(
      container.querySelectorAll("[role='toolbar'] button[aria-label^='React with ']")
    ).map((b) => b.textContent);
    expect(bar).toEqual(["👀", "🎉", "👋"]);
  });

  describe("in Settings → Appearance", () => {
    const slot = (n: number) =>
      container.querySelector<HTMLButtonElement>(`[data-quick-reaction-slot='${n}']`);

    it("starts on Most recent, with no slots", async () => {
      await render(<UserSettingsAppearancePage />);
      expect(container.querySelector<HTMLInputElement>("#quick_reactions_recent")!.checked).toBe(true);
      expect(slot(1)).toBeNull();
    });

    it("My own starts from the row shown now, without tones, and saves at once", async () => {
      mockUser.skin_tone = "1f3fd";
      await render(<UserSettingsAppearancePage />);

      await act(async () => {
        container.querySelector<HTMLInputElement>("#quick_reactions_own")!.click();
      });

      expect(usersService.update).toHaveBeenCalledWith({
        quick_reactions: ["👋", "🎉", "👍", "❤️", "😂"],
      });
      expect(container.querySelector<HTMLInputElement>("#quick_reactions_own")!.checked).toBe(true);
      // Shown in the tone
      expect(slot(1)!.textContent).toBe("👋🏽");
      expect(slot(6)!.getAttribute("aria-label")).toBe("Quick reaction 6: empty. Choose one");
    });

    it("a slot opens the picker with this organization's emoji and takes the pick", async () => {
      mockUser.quick_reactions = ["👍", "❤️", "😂"];
      await render(<UserSettingsAppearancePage />);

      await act(async () => slot(1)!.click());
      expect(mockPickerProps?.customEmojis?.map((e) => e.id)).toEqual(["shipit"]);
      await act(async () => mockPickerProps!.onEmojiClick!({ emoji: "👀" }));
      expect(usersService.update).toHaveBeenLastCalledWith({ quick_reactions: ["👀", "❤️", "😂"] });
      expect(container.querySelector("[data-testid='emoji-picker']")).toBeNull();

      // An empty slot adds at the end; a toned pick is kept without its tone
      await act(async () => slot(5)!.click());
      await act(async () => mockPickerProps!.onEmojiClick!({ emoji: "👋🏿" }));
      expect(usersService.update).toHaveBeenLastCalledWith({
        quick_reactions: ["👀", "❤️", "😂", "👋"],
      });

      // A custom emoji, as :name:
      await act(async () => slot(5)!.click());
      await act(async () => mockPickerProps!.onEmojiClick!({ emoji: "shipit", isCustom: true }));
      expect(usersService.update).toHaveBeenLastCalledWith({
        quick_reactions: ["👀", "❤️", "😂", "👋", ":shipit:"],
      });

      // One already in another slot moves to this one
      await act(async () => slot(2)!.click());
      await act(async () => mockPickerProps!.onEmojiClick!({ emoji: "👀" }));
      expect(usersService.update).toHaveBeenLastCalledWith({
        quick_reactions: ["👀", "😂", "👋", ":shipit:"],
      });
    });

    it("removes a slot and goes back to Most recent", async () => {
      mockUser.quick_reactions = ["👀", "🎉", "👍"];
      await render(<UserSettingsAppearancePage />);

      await act(async () => {
        container.querySelector<HTMLButtonElement>("[aria-label='Remove quick reaction 2']")!.click();
      });
      expect(usersService.update).toHaveBeenLastCalledWith({ quick_reactions: ["👀", "👍"] });
      expect(slot(2)!.textContent).toBe("👍");

      await act(async () => {
        container.querySelector<HTMLInputElement>("#quick_reactions_recent")!.click();
      });
      expect(usersService.update).toHaveBeenLastCalledWith({ quick_reactions: null });
      expect(slot(1)).toBeNull();
    });

    it("puts the set back when the save fails", async () => {
      mockUser.quick_reactions = ["👀"];
      jest.spyOn(console, "error").mockImplementationOnce(() => {});
      (usersService.update as jest.Mock).mockImplementationOnce(() => Promise.reject(new Error("nope")));
      await render(<UserSettingsAppearancePage />);

      await act(async () => {
        container.querySelector<HTMLInputElement>("#quick_reactions_recent")!.click();
      });
      expect(container.querySelector<HTMLInputElement>("#quick_reactions_own")!.checked).toBe(true);
      expect(slot(1)!.textContent).toBe("👀");
    });
  });
});
