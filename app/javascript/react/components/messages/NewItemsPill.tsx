import type { ReactNode } from "react";

type NewItemsPillProps = {
  onClick: () => void;
  children: ReactNode;
} & { [dataAttribute: `data-${string}`]: boolean | string };

/**
 * The pill from useNewItemsPill, centred over the end of a message list just
 * above its composer. It takes no height, so the list and the composer stay
 * where they are when it shows.
 */
export const NewItemsPill = ({
  onClick,
  children,
  ...dataAttributes
}: NewItemsPillProps) => (
  <div className="relative h-0 shrink-0">
    <div className="absolute inset-x-0 bottom-2 flex justify-center pointer-events-none">
      <button
        type="button"
        {...dataAttributes}
        onClick={onClick}
        className="pointer-events-auto rounded-full bg-parletto-plum px-4 py-1.5 text-sm font-medium text-off-white shadow-md hover:bg-parletto-plum/90 cursor-pointer"
      >
        {children}
      </button>
    </div>
  </div>
);
