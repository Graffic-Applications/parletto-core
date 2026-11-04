/**
 * PCORE-296: a bot in the channel is offered in the @mention suggestions like
 * a member, with a BOT badge so people can tell it apart.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MentionAutocompleteDropdown } from "../../../app/javascript/react/components/messages/MentionAutocompleteDropdown";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("MentionAutocompleteDropdown with a bot", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("marks the bot with a BOT badge and picks it like a member", () => {
    const onSelect = jest.fn();
    const bot = { id: 5, name: "Spar agent", bot: true };
    act(() =>
      root.render(
        <MentionAutocompleteDropdown
          isOpen
          listboxId="mentions"
          members={[{ id: 2, name: "Mia Member" }, bot]}
          selectedIndex={0}
          position={{ top: 0, bottom: 0, left: 0, width: 200 }}
          onSelectMember={onSelect}
        />
      )
    );

    const options = Array.from(document.querySelectorAll('[role="option"]'));
    expect(options.map((o) => o.textContent)).toEqual(["Mia Member", "Spar agentBOT"]);
    expect(options[0].querySelector('[data-testid="bot-badge"]')).toBeNull();
    expect(options[1].querySelector('[data-testid="bot-badge"]')).not.toBeNull();

    act(() => (options[1] as HTMLElement).click());
    expect(onSelect).toHaveBeenCalledWith(bot);
  });
});
