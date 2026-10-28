/**
 * PCORE-192: on desktop the content pane mounts at rest. The layout used to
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
