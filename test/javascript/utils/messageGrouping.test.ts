/**
 * Slack-style grouping (PCORE-606): a message from the same person within
 * five minutes of the previous one goes under it, without avatar or name.
 */
import {
  GROUP_WINDOW_MS,
  continuesGroup,
  groupMessages,
} from "../../../app/javascript/react/lib/utils/messageGrouping";
import type { Message } from "../../../app/javascript/react/types";

// Local times, so the day boundary is the viewer's midnight in any TZ
const at = (hours: number, minutes: number, seconds = 0) =>
  new Date(2026, 11, 13, hours, minutes, seconds).toISOString();

let nextId = 1;
const msg = (overrides: Partial<Message> = {}): Message =>
  ({
    id: nextId++,
    kind: "message",
    content: "<div>hi</div>",
    user_id: 2,
    user: { id: 2, name: "Bea" },
    channel_id: 1,
    thread_root_id: null,
    created_at: at(10, 0),
    updated_at: at(10, 0),
    ...overrides,
  }) as unknown as Message;

describe("continuesGroup", () => {
  it("groups the same author within the window", () => {
    const first = msg({ created_at: at(10, 0) });
    expect(continuesGroup(first, msg({ created_at: at(10, 0, 20) }))).toBe(true);
    expect(continuesGroup(first, msg({ created_at: at(10, 5) }))).toBe(true);
  });

  it("starts a new group after a gap longer than the window", () => {
    const first = msg({ created_at: at(10, 0) });
    const later = new Date(
      new Date(first.created_at).getTime() + GROUP_WINDOW_MS + 1000,
    ).toISOString();
    expect(continuesGroup(first, msg({ created_at: later }))).toBe(false);
  });

  it("starts a new group for another author", () => {
    expect(
      continuesGroup(
        msg(),
        msg({ user_id: 3, user: { id: 3, name: "Cy" } as Message["user"] }),
      ),
    ).toBe(false);
  });

  it("starts a new group across midnight", () => {
    const beforeMidnight = msg({ created_at: at(23, 59) });
    const afterMidnight = msg({
      created_at: new Date(2026, 11, 14, 0, 1).toISOString(),
    });
    expect(continuesGroup(beforeMidnight, afterMidnight)).toBe(false);
  });

  it("never groups bot, webhook or system messages", () => {
    const bot = { id: 2, name: "Deploy", bot: true } as Message["user"];
    expect(continuesGroup(msg({ user: bot }), msg({ user: bot }))).toBe(false);
    expect(continuesGroup(msg(), msg({ user: bot }))).toBe(false);

    const app = { name: "CI" } as Message["app"];
    expect(
      continuesGroup(msg({ user_id: null, user: undefined, app }), msg({ user_id: null, user: undefined, app })),
    ).toBe(false);

    expect(continuesGroup(msg({ kind: "system_join" }), msg())).toBe(false);
    expect(continuesGroup(msg(), msg({ kind: "system_join" }))).toBe(false);
  });

  it("starts a new group after a thread root with replies", () => {
    expect(continuesGroup(msg({ reply_count: 2 }), msg())).toBe(false);
    expect(continuesGroup(msg({ reply_count: 0 }), msg())).toBe(true);
  });

  it("starts a new group for a reply also sent to the channel", () => {
    expect(
      continuesGroup(msg(), msg({ thread_root_id: 9, also_in_channel: true })),
    ).toBe(false);
  });

  it("starts a new group when the clock goes backwards", () => {
    expect(
      continuesGroup(msg({ created_at: at(10, 1) }), msg({ created_at: at(10, 0) })),
    ).toBe(false);
  });
});

describe("groupMessages", () => {
  it("marks continuations and the messages they continue", () => {
    const list = [
      msg({ created_at: at(10, 0) }),
      msg({ created_at: at(10, 1) }),
      msg({ created_at: at(10, 2) }),
      msg({ user_id: 3, user: { id: 3, name: "Cy" } as Message["user"], created_at: at(10, 3) }),
    ];
    expect(groupMessages(list)).toEqual([
      { isContinuation: false, hasContinuation: true },
      { isContinuation: true, hasContinuation: true },
      { isContinuation: true, hasContinuation: false },
      { isContinuation: false, hasContinuation: false },
    ]);
  });

  it("starts a new group at the unread divider", () => {
    const list = [msg({ created_at: at(10, 0) }), msg({ created_at: at(10, 1) })];
    expect(groupMessages(list, { breakBeforeId: list[1].id })).toEqual([
      { isContinuation: false, hasContinuation: false },
      { isContinuation: false, hasContinuation: false },
    ]);
  });
});
