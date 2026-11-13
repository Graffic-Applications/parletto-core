import { act } from "react";

// Opens the "More actions" menu of the message hover bar (PCORE-415), where
// everything but reactions and replies lives. Does nothing when the bar has
// no More button (no actions to offer) or the menu is already open.
export const openMoreMenu = async () => {
  if (document.querySelector("[role='menu'][aria-label='More actions']")) return;
  const more = document.querySelector<HTMLButtonElement>(
    "button[aria-label='More actions']"
  );
  if (!more) return;
  await act(async () => more.click());
};
