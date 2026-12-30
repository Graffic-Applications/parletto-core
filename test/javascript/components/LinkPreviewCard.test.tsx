/**
 * GH #18: compact link previews under messages, hidden when the
 * user turns "Show link previews" off.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { LinkPreviewCard } from "../../../app/javascript/react/components/messages/LinkPreviewCard";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { useNotificationHandlers } from "../../../app/javascript/react/lib/hooks/useNotificationHandlers";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type {
  LinkPreview,
  Message as MessageType,
} from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockUser: { current: { show_link_previews?: boolean } | null } = {
  current: null,
};

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser.current }),
}));

const mockOrganization: { current: { link_previews_enabled?: boolean } | null } = {
  current: null,
};

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOptionalOrganization: () =>
    mockOrganization.current ? { currentOrganization: mockOrganization.current } : undefined,
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { removeLinkPreview: jest.fn() },
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

// What Message hands its menus
const mockMenus: {
  contextMenu?: { onRemoveLinkPreview?: () => void };
  bottomSheet?: { onRemoveLinkPreview?: () => void };
} = {};

jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: (props: { onRemoveLinkPreview?: () => void }) => {
    mockMenus.contextMenu = props;
    return null;
  },
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: (props: { onRemoveLinkPreview?: () => void }) => {
    mockMenus.bottomSheet = props;
    return null;
  },
}));

const preview: LinkPreview = {
  url: "https://example.com/post",
  title: "A post",
  description: "About things",
  image_url: "https://example.com/cover.png",
  site_name: "Example",
};

const message: MessageType = {
  id: 7,
  content: '<div>See <a href="https://example.com/post">this</a></div>',
  user_id: 1,
  channel_id: 3,
  created_at: "2026-10-22T10:00:00Z",
  updated_at: "2026-10-22T10:00:00Z",
  user: {
    id: 1,
    name: "Ana",
    email: "ana@example.com",
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
  },
  link_preview: preview,
};

describe("link previews", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element);
    });
  };

  const card = () => container.querySelector('[data-testid="link-preview"]');

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockUser.current = { show_link_previews: true };
    mockOrganization.current = null;
    (messagesService.removeLinkPreview as jest.Mock).mockReset();
    delete mockMenus.contextMenu;
    delete mockMenus.bottomSheet;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  describe("LinkPreviewCard", () => {
    it("shows the site, title and description as a link that opens in a new tab", () => {
      render(<LinkPreviewCard preview={preview} />);

      const link = card() as HTMLAnchorElement;
      expect(link.href).toBe("https://example.com/post");
      expect(link.target).toBe("_blank");
      expect(link.rel).toContain("noopener");
      expect(link.textContent).toContain("Example");
      expect(link.textContent).toContain("A post");
      expect(link.textContent).toContain("About things");
    });

    const thumbnail = () =>
      container.querySelector<HTMLImageElement>('[data-testid="link-preview-thumbnail"]');

    it("shows the same-origin thumbnail, never the page's own image", () => {
      render(
        <LinkPreviewCard
          preview={{ ...preview, thumbnail_url: "/uploads/organizations/1/icons/link-preview-abc" }}
        />
      );

      const img = thumbnail()!;
      expect(img.getAttribute("src")).toBe("/uploads/organizations/1/icons/link-preview-abc");
      expect(img.getAttribute("alt")).toBe("");
      expect(img.className).toContain("object-cover");
      expect(container.innerHTML).not.toContain(preview.image_url);
    });

    it("shows no image without a thumbnail, even when the page has one", () => {
      render(<LinkPreviewCard preview={preview} />);

      expect(card()).not.toBeNull();
      expect(container.querySelector("img")).toBeNull();
    });

    it("shows a thumbnail from the assets CDN but not from other schemes", () => {
      render(
        <LinkPreviewCard
          preview={{ ...preview, thumbnail_url: "https://assets.example.com/1/icons/link-preview-abc" }}
        />
      );
      expect(thumbnail()).not.toBeNull();

      for (const url of ["javascript:alert(1)", "//evil.example/x.png", "data:image/png;base64,AAAA"]) {
        render(<LinkPreviewCard preview={{ ...preview, thumbnail_url: url }} />);
        expect(thumbnail()).toBeNull();
      }
    });

    it("drops the thumbnail when it fails to load and keeps the card", () => {
      render(
        <LinkPreviewCard
          preview={{ ...preview, thumbnail_url: "/uploads/organizations/1/icons/link-preview-abc" }}
        />
      );

      act(() => {
        thumbnail()!.dispatchEvent(new Event("error"));
      });

      expect(thumbnail()).toBeNull();
      expect(card()).not.toBeNull();
    });

    it("renders nothing for a non-http URL", () => {
      render(<LinkPreviewCard preview={{ ...preview, url: "javascript:alert(1)" }} />);
      expect(card()).toBeNull();
    });

    it("renders nothing without a title or description", () => {
      render(<LinkPreviewCard preview={{ ...preview, title: null, description: null }} />);
      expect(card()).toBeNull();
    });

    describe("a YouTube or Vimeo link", () => {
      const youtube: LinkPreview = {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42",
        title: "A video",
        description: "Watch this",
        site_name: "YouTube",
        thumbnail_url: "/uploads/organizations/1/icons/link-preview-yt",
      };
      const vimeo: LinkPreview = { url: "https://vimeo.com/76979871", title: "Another", site_name: "Vimeo" };
      const q = (selector: string, within: ParentNode = container) =>
        within.querySelector<HTMLElement>(selector);
      const embeds = () => container.querySelectorAll<HTMLIFrameElement>("iframe");

      it("shows the card with a play button on the thumbnail and loads nothing from the video's host", () => {
        render(<LinkPreviewCard preview={youtube} />);

        const link = q('[data-testid="link-preview-link"]') as HTMLAnchorElement;
        expect(link.href).toBe(youtube.url);
        expect(link.target).toBe("_blank");
        expect(link.textContent).toContain("A video");
        const play = q('[data-testid="link-preview-play"]')!;
        expect(play.getAttribute("aria-label")).toBe("Play video: A video");
        expect(play.closest("a")).toBeNull();
        expect(q('[data-testid="link-preview-thumbnail"]', play)!.getAttribute("src")).toBe(youtube.thumbnail_url);
        expect(embeds()).toHaveLength(0);
        expect(container.innerHTML).not.toContain("youtube-nocookie");
      });

      it("plays it in a 16:9 iframe on click and closes it again", () => {
        render(<LinkPreviewCard preview={youtube} />);
        act(() => q('[data-testid="link-preview-play"]')!.click());

        const iframe = embeds()[0];
        expect(iframe.src).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&start=42");
        expect(iframe.getAttribute("allow")).toBe("autoplay; fullscreen; picture-in-picture");
        expect(iframe.getAttribute("referrerpolicy")).toBe("strict-origin-when-cross-origin");
        expect(iframe.hasAttribute("sandbox")).toBe(false);
        expect(iframe.parentElement!.className).toContain("aspect-video");
        expect(q('[data-testid="link-preview-thumbnail"]')).toBeNull();

        act(() => q('[aria-label="Close video"]')!.click());
        expect(embeds()).toHaveLength(0);
        expect(q('[data-testid="link-preview-thumbnail"]')).not.toBeNull();
      });

      it("plays on a grey frame when there is no thumbnail", () => {
        render(<LinkPreviewCard preview={vimeo} />);
        const play = q('[data-testid="link-preview-play"]')!;
        expect(play.parentElement!.className).toContain("bg-gray-200");
        expect(q("img")).toBeNull();

        act(() => play.click());
        expect(embeds()[0].src).toBe("https://player.vimeo.com/video/76979871?autoplay=1&dnt=1");
      });

      it("plays one video at a time", () => {
        render(
          <>
            <LinkPreviewCard preview={youtube} />
            <LinkPreviewCard preview={vimeo} />
          </>
        );
        const plays = () => container.querySelectorAll<HTMLElement>('[data-testid="link-preview-play"]');

        act(() => plays()[0].click());
        expect(embeds()).toHaveLength(1);

        act(() => plays()[0].click());
        expect(embeds()).toHaveLength(1);
        expect(embeds()[0].src).toContain("player.vimeo.com");
        expect(plays()).toHaveLength(1);
      });

      it("keeps the plain card for any other link", () => {
        render(<LinkPreviewCard preview={{ ...youtube, url: "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ" }} />);
        expect(card()!.tagName).toBe("A");
        expect(q('[data-testid="link-preview-play"]')).toBeNull();
      });
    });
  });

  describe("Message", () => {
    it("shows the preview by default", () => {
      render(<Message message={message} />);
      expect(card()).not.toBeNull();
    });

    it("hides the preview when the user turned link previews off", () => {
      mockUser.current = { show_link_previews: false };
      render(<Message message={message} />);
      expect(card()).toBeNull();
    });

    it("hides the thumbnail with the preview when link previews are off", () => {
      const withThumbnail = {
        ...message,
        link_preview: { ...preview, thumbnail_url: "/uploads/organizations/1/icons/link-preview-abc" },
      };
      render(<Message message={withThumbnail} />);
      expect(container.querySelector('[data-testid="link-preview-thumbnail"]')).not.toBeNull();

      mockUser.current = { show_link_previews: false };
      render(<Message message={{ ...withThumbnail }} />);
      expect(container.querySelector('[data-testid="link-preview-thumbnail"]')).toBeNull();
    });

    it("hides the preview when the organization turned link previews off, whatever the user's setting", () => {
      mockOrganization.current = { link_previews_enabled: false };
      render(<Message message={message} />);
      expect(card()).toBeNull();

      mockOrganization.current = { link_previews_enabled: true };
      render(<Message message={{ ...message }} />);
      expect(card()).not.toBeNull();
    });

    const removeButton = () =>
      container.querySelector<HTMLButtonElement>('[data-testid="link-preview-remove"]');

    it("gives the author an × that shows on hover, and always on a phone", () => {
      render(<Message message={message} currentUserId={1} />);

      const button = removeButton()!;
      expect(button.getAttribute("aria-label")).toBe("Remove link preview");
      expect(button.className).toContain("opacity-0");
      expect(button.className).toContain("group-hover/preview:opacity-100");
      expect(button.className).toContain("pointer-coarse:opacity-100");
      // Not inside the card's link, so clicking it doesn't open the page
      expect(button.closest("a")).toBeNull();
    });

    it("gives no × to anyone else, or on an app's message", () => {
      render(<Message message={message} currentUserId={2} />);
      expect(card()).not.toBeNull();
      expect(removeButton()).toBeNull();

      render(<Message message={{ ...message, app: { name: "Deploys" } }} currentUserId={1} />);
      expect(removeButton()).toBeNull();
    });

    it("removes the preview at once when the author clicks the ×", async () => {
      (messagesService.removeLinkPreview as jest.Mock).mockResolvedValue({ success: true });
      render(<Message message={message} currentUserId={1} />);

      await act(async () => {
        removeButton()!.click();
      });

      expect(messagesService.removeLinkPreview).toHaveBeenCalledWith(3, 7);
      expect(card()).toBeNull();
    });

    it("puts the preview back when the removal fails", async () => {
      (messagesService.removeLinkPreview as jest.Mock).mockRejectedValue(new Error("nope"));
      render(<Message message={message} currentUserId={1} />);

      await act(async () => {
        removeButton()!.click();
      });

      expect(card()).not.toBeNull();
    });

    it("gives an organization owner the ×, on anyone's message and an app's", () => {
      render(<Message message={message} currentUserId={2} isOrganizationOwner />);
      expect(removeButton()).not.toBeNull();

      render(
        <Message message={{ ...message, app: { name: "Deploys" } }} currentUserId={2} isOrganizationOwner />
      );
      expect(removeButton()).not.toBeNull();
    });

    it("puts Remove preview in both menus for the author, and it removes the card", async () => {
      (messagesService.removeLinkPreview as jest.Mock).mockResolvedValue({ success: true });
      render(<Message message={message} currentUserId={1} />);

      expect(mockMenus.bottomSheet?.onRemoveLinkPreview).toBeInstanceOf(Function);
      await act(async () => {
        mockMenus.contextMenu!.onRemoveLinkPreview!();
      });

      expect(messagesService.removeLinkPreview).toHaveBeenCalledWith(3, 7);
      expect(card()).toBeNull();
      // No card left to remove
      expect(mockMenus.contextMenu?.onRemoveLinkPreview).toBeUndefined();
      expect(mockMenus.bottomSheet?.onRemoveLinkPreview).toBeUndefined();
    });

    it("leaves Remove preview out for anyone else, without a card, or with previews off", () => {
      render(<Message message={message} currentUserId={2} />);
      expect(mockMenus.contextMenu?.onRemoveLinkPreview).toBeUndefined();
      expect(mockMenus.bottomSheet?.onRemoveLinkPreview).toBeUndefined();

      render(<Message message={{ ...message, link_preview: null }} currentUserId={1} />);
      expect(mockMenus.contextMenu?.onRemoveLinkPreview).toBeUndefined();

      mockUser.current = { show_link_previews: false };
      render(<Message message={{ ...message }} currentUserId={1} />);
      expect(mockMenus.contextMenu?.onRemoveLinkPreview).toBeUndefined();
    });

    it("hides the preview of a deleted message", () => {
      render(<Message message={{ ...message, deleted: true }} />);
      expect(card()).toBeNull();
    });
  });

  describe("link_preview notifications", () => {
    it("sets and clears the preview of the matching message", () => {
      let messages: MessageType[] = [
        { ...message, link_preview: null },
        { ...message, id: 8, link_preview: null },
      ];
      const setMessages = (update: React.SetStateAction<MessageType[]>) => {
        messages = typeof update === "function" ? update(messages) : update;
      };
      let handle: ((data: { type: string; [key: string]: unknown }) => void) | undefined;

      function Harness() {
        handle = useNotificationHandlers({ channelId: 3, setMessages }).handleNotification;
        return null;
      }
      render(<Harness />);

      act(() => handle!({ type: "link_preview", channel_id: 3, message_id: 7, link_preview: preview }));
      expect(messages[0].link_preview).toEqual(preview);
      expect(messages[1].link_preview).toBeNull();

      act(() => handle!({ type: "link_preview", channel_id: 3, message_id: 7, link_preview: null }));
      expect(messages[0].link_preview).toBeNull();

      act(() => handle!({ type: "link_preview", channel_id: 99, message_id: 8, link_preview: preview }));
      expect(messages[1].link_preview).toBeNull();
    });
  });
});
