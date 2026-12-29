/**
 * PCORE-843: the skin tone picked once (users.skin_tone) is what every
 * emoji picker starts on, a change in one is saved for all, and the quick
 * reactions, :shortcodes: and Settings use it. Toning comes from
 * emoji-picker-react's own data, so the real package is used, with only its
 * picker component swapped for one that shows the props it got.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { ComposerEmojiPicker } from "../../../app/javascript/react/components/editor/ComposerEmojiPicker";
import { UserSettingsAppearancePage } from "../../../app/javascript/react/components/pages/UserSettingsAppearancePage";
import { usersService } from "../../../app/javascript/react/lib/services/users";
import { quickReactions } from "../../../app/javascript/react/lib/utils/recentEmoji";
import { withSkinTone, type SkinTone } from "../../../app/javascript/react/lib/utils/skinTone";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

type PickerProps = {
  defaultSkinTone?: string;
  skinTonesDisabled?: boolean;
  onSkinToneChange?: (tone: string) => void;
};
let mockPickerProps: PickerProps | null = null;
jest.mock("emoji-picker-react", () => {
  const actual = jest.requireActual("emoji-picker-react");
  return {
    ...actual,
    __esModule: true,
    default: (props: PickerProps) => {
      mockPickerProps = props;
      return <div data-testid="emoji-picker" data-skin-tone={props.defaultSkinTone} />;
    },
  };
});

let mockUser: { id: number; name: string; skin_tone?: SkinTone; recent_emoji?: string[] };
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

describe("withSkinTone", () => {
  it("tones an emoji that takes a tone, and only those", () => {
    expect(withSkinTone("👍", "1f3fd")).toBe("👍🏽");
    expect(withSkinTone("👋", "1f3ff")).toBe("👋🏿");
    expect(withSkinTone("✌️", "1f3fb")).toBe("✌🏻");
    expect(withSkinTone("✌", "1f3fb")).toBe("✌🏻");
    expect(withSkinTone("🏃‍♂️", "1f3fc")).toBe("🏃🏼‍♂️");
    expect(withSkinTone("🎉", "1f3fd")).toBe("🎉");
    expect(withSkinTone("❤️", "1f3fd")).toBe("❤️");
    expect(withSkinTone(":shipit:", "1f3fd")).toBe(":shipit:");
    expect(withSkinTone("", "1f3fd")).toBe("");
  });

  it("gives two people the same tone", () => {
    expect(withSkinTone("🧑‍🤝‍🧑", "1f3fd")).toBe("🧑🏽‍🤝‍🧑🏽");
  });

  it("re-tones a toned emoji, and neutral takes the tone off", () => {
    expect(withSkinTone("👍🏿", "1f3fb")).toBe("👍🏻");
    expect(withSkinTone("👍🏿", "neutral")).toBe("👍");
    expect(withSkinTone("👍", "neutral")).toBe("👍");
  });
});

describe("quickReactions with a skin tone", () => {
  it("tones the recent emoji and the fixed three, once each", () => {
    expect(quickReactions(["👍🏿", "🎉", "👋"], 6, () => true, "1f3fc")).toEqual([
      "👍🏼",
      "🎉",
      "👋🏼",
      "❤️",
      "😂",
    ]);
    expect(quickReactions(undefined, 3, () => true, "neutral")).toEqual(["👍", "❤️", "😂"]);
  });
});

describe("the skin tone in the app", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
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
  };

  beforeEach(() => {
    mockPickerProps = null;
    mockUser = { id: 1, name: "Me", skin_tone: "1f3fd", recent_emoji: ["👋", "🎉"] };
    (usersService.update as jest.Mock).mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("tones the quick reactions on the phone's sheet and the desktop bar", () => {
    render(<MessageBottomSheet message={message} currentUserId={1} isOpen onClose={jest.fn()} />);
    const sheet = Array.from(
      document.querySelectorAll("[role='dialog'] button[aria-label^='React with ']")
    ).map((b) => b.textContent);
    expect(sheet).toEqual(["👋🏽", "🎉", "👍🏽", "❤️", "😂"]);

    render(<MessageContextMenu message={message} currentUserId={1} />);
    const bar = Array.from(
      container.querySelectorAll("[role='toolbar'] button[aria-label^='React with ']")
    ).map((b) => b.textContent);
    expect(bar).toEqual(["👋🏽", "🎉", "👍🏽"]);
  });

  it("opens the picker on the user's tone and saves a change there", async () => {
    const anchor = document.createElement("button");
    container.appendChild(anchor);
    const Picker = () => (
      <ComposerEmojiPicker open anchor={anchor} onOpenChange={jest.fn()} onPick={jest.fn()} />
    );
    render(<Picker />);

    expect(mockPickerProps?.skinTonesDisabled).toBeFalsy();
    expect(mockPickerProps?.defaultSkinTone).toBe("1f3fd");

    await act(async () => {
      mockPickerProps!.onSkinToneChange!("1f3ff");
    });
    expect(usersService.update).toHaveBeenCalledWith({ skin_tone: "1f3ff" });
    // Applied at once: the picker opened next starts on it
    expect(mockPickerProps?.defaultSkinTone).toBe("1f3ff");
  });

  it("shows the tone in Settings and saves a pick there", async () => {
    render(<UserSettingsAppearancePage />);
    const medium = container.querySelector<HTMLInputElement>("#skin_tone_1f3fd")!;
    expect(medium.checked).toBe(true);
    expect(container.querySelector("label[for='skin_tone_1f3fb']")!.textContent).toBe("✋🏻Light");

    await act(async () => {
      container.querySelector<HTMLInputElement>("#skin_tone_neutral")!.click();
    });
    expect(usersService.update).toHaveBeenCalledWith({ skin_tone: "neutral" });
    expect(container.querySelector<HTMLInputElement>("#skin_tone_neutral")!.checked).toBe(true);
  });
});
