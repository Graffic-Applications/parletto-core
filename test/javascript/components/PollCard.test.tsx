/**
 * Tests for PollCard (PCORE-17): voting, changing a vote and live
 * "poll_update" counts.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { PollCard } from "../../../app/javascript/react/components/messages/PollCard";
import { pollsService } from "../../../app/javascript/react/lib/services/polls";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import type { Poll } from "../../../app/javascript/react/types";

let notify: (data: NotificationData) => void = () => {};

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: NotificationData) => void) => {
    notify = handler;
  },
}));

jest.mock("../../../app/javascript/react/lib/services/polls", () => ({
  pollsService: { vote: jest.fn() },
}));

jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const vote = pollsService.vote as jest.Mock;

const basePoll: Poll = {
  id: 7,
  message_id: 3,
  question: "Lunch?",
  options: [
    { id: 11, text: "Pizza", votes_count: 1 },
    { id: 12, text: "Sushi", votes_count: 3 },
  ],
  total_votes: 4,
  my_option_id: null,
};

describe("PollCard", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (poll: Poll = basePoll) => {
    act(() => {
      root.render(<PollCard poll={poll} channelId={5} />);
    });
  };

  const optionButton = (text: string) =>
    Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(text)
    )!;

  beforeEach(() => {
    vote.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the question, options, counts and percentages", () => {
    render();

    expect(container.textContent).toContain("Lunch?");
    expect(optionButton("Pizza").textContent).toContain("1 · 25%");
    expect(optionButton("Sushi").textContent).toContain("3 · 75%");
    expect(container.textContent).toContain("4 votes");
    expect(optionButton("Pizza").getAttribute("aria-pressed")).toBe("false");
  });

  it("votes through pollsService and marks the chosen option", async () => {
    vote.mockResolvedValue({
      success: true,
      poll: {
        ...basePoll,
        options: [
          { id: 11, text: "Pizza", votes_count: 2 },
          { id: 12, text: "Sushi", votes_count: 3 },
        ],
        total_votes: 5,
        my_option_id: 11,
      },
    });
    render();

    await act(async () => {
      optionButton("Pizza").click();
    });

    expect(vote).toHaveBeenCalledWith(5, 7, 11);
    expect(optionButton("Pizza").getAttribute("aria-pressed")).toBe("true");
    expect(optionButton("Pizza").textContent).toContain("2 · 40%");
    expect(container.textContent).toContain("5 votes");
  });

  it("clicking another option changes the vote; clicking the current one does nothing", async () => {
    vote.mockResolvedValue({ success: true, poll: { ...basePoll, my_option_id: 12 } });
    render({ ...basePoll, my_option_id: 11 });

    await act(async () => {
      optionButton("Pizza").click();
    });
    expect(vote).not.toHaveBeenCalled();

    await act(async () => {
      optionButton("Sushi").click();
    });
    expect(vote).toHaveBeenCalledWith(5, 7, 12);
    expect(optionButton("Sushi").getAttribute("aria-pressed")).toBe("true");
  });

  it("applies live poll_update counts for this poll only", () => {
    render();

    act(() => {
      notify({
        type: "poll_update",
        poll: { ...basePoll, id: 99, total_votes: 50 },
      });
    });
    expect(container.textContent).toContain("4 votes");

    act(() => {
      notify({
        type: "poll_update",
        channel_id: 5,
        message_id: 3,
        poll: {
          ...basePoll,
          options: [
            { id: 11, text: "Pizza", votes_count: 1 },
            { id: 12, text: "Sushi", votes_count: 4 },
          ],
          total_votes: 5,
        },
      });
    });
    expect(optionButton("Sushi").textContent).toContain("4 · 80%");
    expect(container.textContent).toContain("5 votes");
  });
});
