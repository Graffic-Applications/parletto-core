import { RefObject, useEffect, useLayoutEffect, useState } from "react";

// A divider is stuck when sticky positioning has moved it down from where it
// sits in its day's section, the top of it
const isStuck = (divider: HTMLElement) => {
  const section = divider.parentElement;
  if (!section) return false;
  return (
    divider.getBoundingClientRect().top > section.getBoundingClientRect().top + 0.5
  );
};

/**
 * Which date divider is floating at the top of a message list (PCORE-926),
 * as its data-date-divider day, or null. Each day's messages are a section
 * with its divider first and sticky, so the divider of the day at the top
 * of the list floats there until the next day's pushes it away; the stuck
 * one shows just its pill, without the rules at its sides. Worked out on
 * scroll and as the messages change (a prepended page, a live message).
 */
export const useStuckDateDivider = (
  containerRef: RefObject<HTMLElement | null>,
  listMounted: boolean,
  // The loaded messages: what can change which day is at the top
  messages: unknown,
) => {
  const [stuckDay, setStuckDay] = useState<string | null>(null);

  const update = () => {
    const container = containerRef.current;
    if (!container) {
      setStuckDay(null);
      return;
    }
    const dividers = container.querySelectorAll<HTMLElement>("[data-date-divider]");
    // The days above the top have theirs pushed to their ends, so moved
    // too: the floating one is the last
    let day: string | null = null;
    for (const divider of dividers) {
      if (isStuck(divider)) day = divider.dataset.dateDivider ?? null;
    }
    setStuckDay(day);
  };

  // Messages may have come or gone above the top
  useLayoutEffect(update, [containerRef, listMounted, messages]);

  useEffect(() => {
    const container = containerRef.current;
    if (!listMounted || !container) return;
    container.addEventListener("scroll", update, { passive: true });
    return () => container.removeEventListener("scroll", update);
  }, [containerRef, listMounted]);

  return stuckDay;
};
