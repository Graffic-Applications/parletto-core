/**
 * PCORE-492: the Get started card ticks steps on real outcomes. Invite
 * your team waits for someone to join and counts pending invitations; Set up
 * email is listed only when the server sends none; Turn on notifications
 * ticks from this browser's own Web Push subscription and never prompts.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import {
  EMAIL_SETUP_DOCS_URL,
  GetStartedCard,
} from "../../../app/javascript/react/components/pages/GetStartedCard";
import type { DashboardGetStarted } from "../../../app/javascript/react/lib/services/dashboard";
import {
  currentSubscription,
  subscribeThisDevice,
  webPushSupported,
} from "../../../app/javascript/react/lib/utils/webPush";
import { inNativeShell } from "../../../app/javascript/react/lib/utils/nativeShell";

jest.mock("../../../app/javascript/react/lib/utils/webPush", () => ({
  webPushSupported: jest.fn(),
  currentSubscription: jest.fn(),
  subscribeThisDevice: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/utils/nativeShell", () => ({
  inNativeShell: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supportedMock = webPushSupported as jest.Mock;
const subscriptionMock = currentSubscription as jest.Mock;
const nativeShellMock = inNativeShell as jest.Mock;

const open: DashboardGetStarted = {
  invite_team: false,
  pending_invitations: 0,
  set_up_email: null,
  create_channel: false,
  send_message: false,
  notifications: false,
  organization_icon: false,
  channel_id: 9,
};

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("GetStartedCard", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (getStarted: Partial<DashboardGetStarted> = {}) => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <GetStartedCard
            getStarted={{ ...open, ...getStarted }}
            base="/organizations/7"
            onDismiss={() => Promise.resolve()}
          />
        </MemoryRouter>
      );
    });
    await flush();
  };

  const card = () => container.querySelector('section[aria-labelledby="get-started-heading"]');
  const step = (key: string) => container.querySelector(`[data-step="${key}"]`);
  const order = () => Array.from(container.querySelectorAll("[data-step]")).map((li) => li.getAttribute("data-step"));

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    supportedMock.mockReset().mockReturnValue(true);
    subscriptionMock.mockReset().mockResolvedValue(null);
    nativeShellMock.mockReset().mockReturnValue(false);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("lists invite, email, channel, first message, notifications and icon, in that order", async () => {
    await render({ set_up_email: false });

    expect(order()).toEqual([
      "invite_team",
      "set_up_email",
      "create_channel",
      "send_message",
      "notifications",
      "organization_icon",
    ]);
    expect(card()?.textContent).toContain("Six quick steps to set up your organization. 0 of 6 done.");
    expect(card()?.getAttribute("data-get-started-steps")).toBe(
      "invite_team set_up_email create_channel send_message notifications organization_icon"
    );
  });

  describe("Invite your team", () => {
    it("stays open while invitations are pending, saying how many", async () => {
      await render({ pending_invitations: 1 });

      expect(step("invite_team")?.getAttribute("data-complete")).toBe("false");
      expect(step("invite_team")?.querySelector("a")?.getAttribute("href")).toBe("/organizations/7/settings/members");
      expect(step("invite_team")?.textContent).toContain("1 invitation pending");

      await render({ pending_invitations: 3 });
      expect(step("invite_team")?.textContent).toContain("3 invitations pending");
    });

    it("says nothing about invitations when none are pending", async () => {
      await render();

      expect(step("invite_team")?.textContent).toBe("Invite your team");
    });

    it("is done once someone has joined", async () => {
      await render({ invite_team: true });

      expect(step("invite_team")?.getAttribute("data-complete")).toBe("true");
      expect(step("invite_team")?.querySelector("a")).toBeNull();
      expect(step("invite_team")?.textContent).toContain("(done)");
    });
  });

  describe("Set up email", () => {
    it("is left out when the server has had mail all along", async () => {
      await render({ set_up_email: null });

      expect(step("set_up_email")).toBeNull();
      expect(card()?.textContent).toContain("Five quick steps");
    });

    it("links to the email docs while SMTP is missing", async () => {
      await render({ set_up_email: false });

      const link = step("set_up_email")?.querySelector("a");
      expect(link?.textContent).toBe("Set up email so invitations and password resets reach people");
      expect(link?.getAttribute("href")).toBe(EMAIL_SETUP_DOCS_URL);
      expect(link?.getAttribute("target")).toBe("_blank");
      expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    });

    it("is done once SMTP is configured", async () => {
      await render({ set_up_email: true });

      expect(step("set_up_email")?.getAttribute("data-complete")).toBe("true");
      expect(step("set_up_email")?.querySelector("a")).toBeNull();
    });
  });

  describe("Create a channel, first message and icon", () => {
    it("link to where each is done, and tick from the server", async () => {
      await render();
      expect(step("create_channel")?.querySelector("a")?.getAttribute("href")).toBe("/organizations/7/channels/new");
      expect(step("send_message")?.querySelector("a")?.getAttribute("href")).toBe("/organizations/7/channels/9");
      expect(step("organization_icon")?.querySelector("a")?.getAttribute("href")).toBe("/organizations/7/settings/details");

      await render({ create_channel: true, send_message: true, organization_icon: true });
      for (const key of ["create_channel", "send_message", "organization_icon"]) {
        expect(step(key)?.getAttribute("data-complete")).toBe("true");
      }
    });

    it("first message has no link without a channel", async () => {
      await render({ channel_id: null });

      expect(step("send_message")?.querySelector("a")).toBeNull();
    });
  });

  describe("Turn on notifications", () => {
    it("links to the notification settings while this browser has no subscription, without prompting", async () => {
      await render();

      expect(step("notifications")?.getAttribute("data-complete")).toBe("false");
      expect(step("notifications")?.querySelector("a")?.getAttribute("href")).toBe("/user/settings/notifications");
      expect(subscribeThisDevice).not.toHaveBeenCalled();
    });

    it("is done when this browser holds a subscription", async () => {
      subscriptionMock.mockResolvedValue({ endpoint: "https://push.example.com/device" });
      await render();

      expect(step("notifications")?.getAttribute("data-complete")).toBe("true");
    });

    it("goes by this browser, not the owner's other devices", async () => {
      await render({ notifications: true });

      expect(step("notifications")?.getAttribute("data-complete")).toBe("false");
    });

    it("is left out where Web Push can't work, or in the native apps", async () => {
      supportedMock.mockReturnValue(false);
      await render();
      expect(step("notifications")).toBeNull();
      expect(subscriptionMock).not.toHaveBeenCalled();

      act(() => root.unmount());
      root = createRoot(container);
      supportedMock.mockReturnValue(true);
      nativeShellMock.mockReturnValue(true);
      await render();
      expect(step("notifications")).toBeNull();
    });
  });

  it("goes away once this browser's subscription finishes the last step", async () => {
    subscriptionMock.mockResolvedValue({ endpoint: "https://push.example.com/device" });
    await render({ invite_team: true, create_channel: true, send_message: true, organization_icon: true });

    expect(card()).toBeNull();
  });

  it("keeps the dismiss button", async () => {
    await render();

    expect(container.querySelector('button[aria-label="Dismiss Get started"]')).not.toBeNull();
  });
});
