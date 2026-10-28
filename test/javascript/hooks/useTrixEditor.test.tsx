/**
 * PCORE-214: the initial content is loaded once. TrixEditor and the hook's
 * readiness check both load it, and a second loadHTML put the caret back at
 * the start after autoFocus had moved it to the end.
 */
import React, { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  useTrixEditor,
  UseTrixEditorReturn,
} from "../../../app/javascript/react/lib/hooks/useTrixEditor";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useTrixEditor", () => {
  let container: HTMLDivElement;
  let root: Root;
  let api: UseTrixEditorReturn;
  const loadHTML = jest.fn();

  const Harness = () => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    api = useTrixEditor({ containerRef, initialContent: "<div>Hi</div>" });
    return (
      <div ref={containerRef}>
        <trix-toolbar />
        <trix-editor
          ref={(el) => {
            if (el) {
              (el as unknown as { editor: unknown }).editor = {
                loadHTML,
                getDocument: () => ({ getLength: () => 3 }),
                setSelectedRange: jest.fn(),
              };
            }
          }}
        />
      </div>
    );
  };

  beforeEach(() => {
    jest.useFakeTimers();
    loadHTML.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  it("loads the same content only once", () => {
    act(() => root.render(<Harness />));
    act(() => api.loadContent("<div>Hi</div>"));
    act(() => {
      jest.advanceTimersByTime(500);
    });

    expect(loadHTML).toHaveBeenCalledTimes(1);
    expect(loadHTML).toHaveBeenCalledWith("<div>Hi</div>");
  });

  it("loads different content", () => {
    act(() => root.render(<Harness />));
    act(() => api.loadContent("<div>Hi</div>"));
    act(() => api.loadContent("<div>Bye</div>"));

    expect(loadHTML.mock.calls).toEqual([["<div>Hi</div>"], ["<div>Bye</div>"]]);
  });
});
