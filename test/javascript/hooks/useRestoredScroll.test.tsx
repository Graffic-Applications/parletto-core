/**
 * A list keeps its scroll position for its history entry: back to it lands
 * on the same rows, a new visit starts at the top.
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { useRestoredScroll } from "../../../app/javascript/react/lib/hooks/useRestoredScroll";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const List = ({ ready }: { ready: boolean }) => {
  const ref = useRef<HTMLDivElement>(null);
  useRestoredScroll(ref, ready);
  return (
    <div ref={ref} data-list>
      <Link to="/elsewhere" data-away>
        Away
      </Link>
    </div>
  );
};

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

// jsdom goes back asynchronously, later under load: wait for its popstate
const goBack = async () => {
  const popped = new Promise((resolve) =>
    window.addEventListener("popstate", resolve, { once: true })
  );
  act(() => window.history.back());
  await act(async () => {
    await popped;
  });
  await flush();
};

describe("useRestoredScroll", () => {
  let container: HTMLDivElement;
  let root: Root;
  const list = () => container.querySelector<HTMLElement>("[data-list]");

  const render = (ready = true) =>
    act(() => {
      root.render(
        <BrowserRouter>
          <Routes>
            <Route path="/list" element={<List ready={ready} />} />
            <Route
              path="/elsewhere"
              element={
                <Link to="/list" data-again>
                  The list again
                </Link>
              }
            />
          </Routes>
        </BrowserRouter>
      );
    });

  const scrollTo = (top: number) =>
    act(() => {
      list()!.scrollTop = top;
      list()!.dispatchEvent(new Event("scroll"));
    });

  beforeEach(() => {
    window.history.replaceState(null, "", "/list");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("lands back on the same position", async () => {
    render();
    scrollTo(480);
    act(() => container.querySelector<HTMLElement>("[data-away]")!.click());
    expect(list()).toBeNull();

    await goBack();

    expect(list()!.scrollTop).toBe(480);
  });

  it("waits for the rows before restoring", async () => {
    render();
    scrollTo(300);
    act(() => container.querySelector<HTMLElement>("[data-away]")!.click());
    await goBack();
    act(() => root.unmount());
    root = createRoot(container);

    render(false);
    expect(list()!.scrollTop).toBe(0);
    render(true);

    expect(list()!.scrollTop).toBe(300);
  });

  it("starts a new visit at the top", async () => {
    render();
    scrollTo(200);
    act(() => container.querySelector<HTMLElement>("[data-away]")!.click());
    act(() => container.querySelector<HTMLElement>("[data-again]")!.click());

    expect(list()!.scrollTop).toBe(0);
  });
});
