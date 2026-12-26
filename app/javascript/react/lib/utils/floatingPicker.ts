// Placing a picker (the emoji pickers) as a fixed element over everything,
// the composer included: messages and the composer sit in containers that
// clip, stack below one another, and the channel column's transform would
// offset a fixed element inside it.

export type PickerPlacement = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export const PICKER_MARGIN = 8;

// Where a picker is portalled: the body, or the dialog the anchor is in (the
// edit dialog), whose focus trap and outside-click close would otherwise
// take the picker for the page behind it
export const pickerPortalTarget = (anchor: HTMLElement | null): HTMLElement =>
  anchor?.closest<HTMLElement>("[role='dialog']") ?? document.body;

// Where 0,0 of a fixed element in the target lands: a transformed dialog is
// the containing block of its fixed children
export const fixedOrigin = (target: HTMLElement) => {
  if (target === document.body) return { left: 0, top: 0 };
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;left:0;top:0;width:0;height:0";
  target.appendChild(probe);
  const { left, top } = probe.getBoundingClientRect();
  probe.remove();
  return { left, top };
};

// Below the button, its right edge on the button's, as in Slack; above it
// when there is no room below (the last messages, over the composer); on
// whichever side has more room, shorter, when neither fits. Always inside
// the viewport.
export const placeBesideButton = (
  button: HTMLElement,
  size: { width: number; height: number; minHeight: number },
  gap = 8
): PickerPlacement => {
  const rect = button.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const width = Math.min(size.width, clientWidth - 2 * PICKER_MARGIN);
  const left = Math.max(
    PICKER_MARGIN,
    Math.min(rect.right - width, clientWidth - width - PICKER_MARGIN)
  );
  const roomBelow = clientHeight - PICKER_MARGIN - (rect.bottom + gap);
  const roomAbove = rect.top - gap - PICKER_MARGIN;
  const below = roomBelow >= size.height || roomBelow >= roomAbove;
  const height = Math.min(
    size.height,
    clientHeight - 2 * PICKER_MARGIN,
    Math.max(size.minHeight, below ? roomBelow : roomAbove)
  );
  const top = below
    ? Math.min(rect.bottom + gap, clientHeight - PICKER_MARGIN - height)
    : Math.max(PICKER_MARGIN, rect.top - gap - height);
  return { left, top, width, height };
};
