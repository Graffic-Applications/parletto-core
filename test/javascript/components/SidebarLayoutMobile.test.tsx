/**
 * On a phone, the content pane shows for any route that is not the
 * sidebar itself, however the user got there. It used to show only after a
 * tap on a sidebar row, so a search result, the channel browser or New DM
 * changed the URL but left the sidebar on screen.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Link, useLocation, useNavigate } from "react-router-dom";
import { SidebarLayout, SidebarConfig } from "../../../app/javascript/react/components/layout/SidebarLayout";

// Render the motion elements as plain ones, exposing where the sidebar is
// animated to, so the test sees the layout decision rather than the animation.
jest.mock("framer-motion", () => {
  const React = jest.requireActual("react");
  const strip = (props: Record<string, unknown>) => {
    const rest = { ...props };
    ["custom", "variants", "initial", "exit", "transition"].forEach((key) => delete rest[key]);
    return rest;
  };
  return {
    motion: {
      div: ({ animate, ...props }: { animate?: { x?: string | number } }) =>
        React.createElement("div", { ...strip(props), "data-sidebar-x": String(animate?.x) }),
      main: ({ animate: _animate, ...props }: { animate?: unknown }) =>
        React.createElement("main", strip(props)),
    },
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    useReducedMotionConfig: () => null,
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOME = "/organizations/1";

function SearchResult() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(`${HOME}/channels/5?message=9`)}>
      Search result
    </button>
  );
}

function OrgLayout() {
  const location = useLocation();
  const config: SidebarConfig = {
    header: <SearchResult />,
    sections: [
      {
        title: "Channels",
        headerAction: <Link to={`${HOME}/channels/new`}>Browse channels</Link>,
        items: [
          {
            icon: <span />,
            label: "general",
            to: `${HOME}/channels/5`,
            isActive: (pathname: string) => pathname.includes("/channels/5"),
          },
        ],
      },
      {
        title: "Direct messages",
        headerAction: <Link to={`${HOME}/dms/new`}>New direct message</Link>,
      },
    ],
  };
  const shouldShowContent = () => location.pathname !== HOME;

  return (
    <SidebarLayout config={config} shouldShowContent={shouldShowContent}>
      <span data-testid="content">{location.pathname + location.search}</span>
      <Link to={HOME}>Back to sidebar</Link>
    </SidebarLayout>
  );
}

describe("SidebarLayout on a phone", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalWidth = window.innerWidth;

  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
  });

  const render = (path: string) =>
    act(() => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <OrgLayout />
        </MemoryRouter>
      );
    });

  const content = () => container.querySelector("main [data-testid='content']");
  const sidebarX = () => container.querySelector("[data-sidebar-x]")?.getAttribute("data-sidebar-x");
  const click = (text: string) =>
    act(() => {
      const target = [...container.querySelectorAll("a, button")].find((el) => el.textContent === text);
      if (!target) throw new Error(`no "${text}" control`);
      (target as HTMLElement).click();
    });

  it("shows only the sidebar on the org home", () => {
    render(HOME);
    expect(content()).toBeNull();
    expect(sidebarX()).toBe("0");
  });

  it.each([
    ["Search result", `${HOME}/channels/5?message=9`],
    ["Browse channels", `${HOME}/channels/new`],
    ["New direct message", `${HOME}/dms/new`],
    ["general", `${HOME}/channels/5`],
  ])("slides the content in after %s from a fresh org home", (control, url) => {
    render(HOME);
    click(control);

    expect(content()?.textContent).toBe(url);
    expect(sidebarX()).toBe("-100%");
  });

  it("shows the content on a hard load of a content route", () => {
    render(`${HOME}/channels/new`);
    expect(content()?.textContent).toBe(`${HOME}/channels/new`);
  });

  it("goes back to the sidebar on returning to the org home", () => {
    render(HOME);
    click("Browse channels");
    click("Back to sidebar");

    expect(content()).toBeNull();
    expect(sidebarX()).toBe("0");
  });
});
