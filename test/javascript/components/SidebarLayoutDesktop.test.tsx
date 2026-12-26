/**
 * On desktop the content pane mounts at rest. The layout used to
 * render the phone variant first and learn the width in an effect, so after
 * every full page load the whole pane slid in from the right.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { SidebarLayout } from "../../../app/javascript/react/components/layout/SidebarLayout";

// Record the props each motion.main render got, so the test sees how the very
// first render set up the pane's animation.
const mainRenders: Array<{ initial?: unknown; transition?: unknown }> = [];

jest.mock("framer-motion", () => {
  const React = jest.requireActual("react");
  const strip = (props: Record<string, unknown>) => {
    const rest = { ...props };
    ["custom", "variants", "initial", "animate", "exit", "transition"].forEach((key) => delete rest[key]);
    return rest;
  };
  return {
    motion: {
      div: (props: Record<string, unknown>) => React.createElement("div", strip(props)),
      main: (props: Record<string, unknown>) => {
        mainRenders.push({ initial: props.initial, transition: props.transition });
        return React.createElement("main", strip(props));
      },
    },
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    useReducedMotionConfig: () => null,
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("SidebarLayout on a first render", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalWidth = window.innerWidth;

  beforeEach(() => {
    mainRenders.length = 0;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
  });

  const renderAt = (width: number) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/1/channels/5"]}>
          <SidebarLayout config={{}}>
            <span>channel</span>
          </SidebarLayout>
        </MemoryRouter>
      );
    });
  };

  it("mounts the desktop content pane at rest", () => {
    renderAt(1400);

    expect(mainRenders[0]).toEqual({ initial: "center", transition: { duration: 0 } });
  });

  it("still slides the content pane in on a phone", () => {
    renderAt(390);

    expect(mainRenders[0].initial).toBe("enter");
    expect(mainRenders[0].transition).toMatchObject({ type: "tween", duration: 0.3 });
  });
});

/**
 * Screen readers get the sidebar as a named navigation, the open
 * channel as the current page, and an unread badge as "3 unread messages".
 */
describe("SidebarLayout for screen readers", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/1/channels/5"]}>
          <SidebarLayout
            config={{
              navLabel: "Channels and direct messages",
              sections: [
                {
                  title: "Channels",
                  items: [
                    { icon: <span />, label: "general", to: "/organizations/1/channels/5", isActive: (p) => p.includes("/channels/5"), badge: 3 },
                    { icon: <span />, label: "random", to: "/organizations/1/channels/6", isActive: (p) => p.includes("/channels/6"), badge: 1 },
                    { icon: <span />, label: "busy", to: "/organizations/1/channels/7", isActive: (p) => p.includes("/channels/7"), badge: "99+" },
                    { icon: <span />, label: "quiet", to: "/organizations/1/channels/8", isActive: (p) => p.includes("/channels/8"), badge: 0 },
                    { icon: <span />, label: "blank", to: "/organizations/1/channels/9", isActive: (p) => p.includes("/channels/9"), badge: "" },
                  ],
                },
              ],
            }}
          >
            <span>channel</span>
          </SidebarLayout>
        </MemoryRouter>
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const link = (label: string) =>
    [...container.querySelectorAll("nav a")].find((a) => a.textContent?.startsWith(label))!;

  it("names the navigation", () => {
    expect(container.querySelector("nav")?.getAttribute("aria-label")).toBe("Channels and direct messages");
  });

  it("marks only the open channel as the current page", () => {
    expect(link("general").getAttribute("aria-current")).toBe("page");
    expect(link("random").hasAttribute("aria-current")).toBe(false);
  });

  it("reads the unread badge as a count of unread messages", () => {
    expect(link("general").textContent).toBe("general3 unread messages");
    expect(link("random").textContent).toBe("random1 unread message");
    expect(link("busy").textContent).toBe("busy99+ unread messages");
    expect(link("general").querySelector(".sr-only")?.textContent).toBe(" unread messages");
  });

  // A caller passing a count of 0 gets no badge, never a pill reading 0
  it("renders no badge for a count of 0 or an empty one", () => {
    expect(link("quiet").textContent).toBe("quiet");
    expect(link("quiet").querySelector("span.rounded-full")).toBeNull();
    expect(link("blank").textContent).toBe("blank");
    expect(link("blank").querySelector("span.rounded-full")).toBeNull();
  });

  it("puts the content pane in the main landmark", () => {
    expect(container.querySelectorAll("main")).toHaveLength(1);
    expect(container.querySelector("main")?.textContent).toBe("channel");
  });
});
