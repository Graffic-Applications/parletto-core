import type { ReactNode } from "react";

type NewItemsPillProps = {
  onClick: () => void;
  children: ReactNode;
  // "top" for the "↑ N new messages" pill over the start of the list
  placement?: "top" | "bottom";
  "aria-label"?: string;
} & { [dataAttribute: `data-${string}`]: boolean | string };

/**
 * The pill from useNewItemsPill, centred over the end of a message list just
 * above its composer, or with placement="top" the one from useUnreadJumpPill
 * over the start of the list, just under what is above it (the header, the
 * connection strip). It takes no height, so the list and the composer stay
 * where they are when it shows.
 */
export const NewItemsPill = ({
  onClick,
  children,
  placement = "bottom",
  ...attributes
}: NewItemsPillProps) => (
  <div className="relative h-0 shrink-0">
    <div
      className={`absolute inset-x-0 flex justify-center pointer-events-none ${
        placement === "top" ? "top-2 z-10" : "bottom-2"
      }`}
    >
      <button
        type="button"
        {...attributes}
        onClick={onClick}
        className="pointer-events-auto rounded-full bg-parletto-plum px-4 py-1.5 text-sm font-medium text-off-white shadow-md hover:bg-parletto-plum/90 cursor-pointer"
      >
        {children}
      </button>
    </div>
  </div>
);
