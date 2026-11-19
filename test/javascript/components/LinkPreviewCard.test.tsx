/**
 * GH #18: compact link previews under messages, hidden when the
 * user turns "Show link previews" off.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { LinkPreviewCard } from "../../../app/javascript/react/components/messages/LinkPreviewCard";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { useNotificationHandlers } from "../../../app/javascript/react/lib/hooks/useNotificationHandlers";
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

jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: () => null,
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: () => null,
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
