/**
 * PCORE-204: the read state for the "New messages" divider is taken from a
 * channel response fetched while the channel is open, before it is marked
 * read, and stays the same until another channel is opened.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { useReadMarker } from "../../../app/javascript/react/lib/hooks/useReadMarker";
import type { ChannelWithMembership } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const channel = (id: number, lastReadAt: string | undefined) =>
  ({
    id,
    membership: { id: 1, channel_id: id, user_id: 1, muted: false, last_read_at: lastReadAt },
  }) as ChannelWithMembership;

// A response fetched after the channel was opened
const fresh = (offset = 0) => Date.now() + 60_000 + offset;

describe("useReadMarker", () => {
  let container: HTMLDivElement;
  let root: Root;
  let result: { lastReadAt: string | null; ready: boolean };
  const markAsRead = jest.fn();

  function Probe(props: {
    channelId: number;
    channel?: ChannelWithMembership;
    dataUpdatedAt: number;
  }) {
    result = useReadMarker(
      props.channelId,
      props.channel,
      props.dataUpdatedAt,
      markAsRead
    );
    return null;
  }

  const render = (props: Parameters<typeof Probe>[0]) =>
    act(() => root.render(<Probe {...props} />));

  beforeEach(() => {
    markAsRead.mockReset();
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => act(() => root.unmount()));

  it("ignores a cached response from before the channel was opened, then captures the fresh one and marks read", () => {
    const openedAt = Date.now();
    render({ channelId: 5, channel: channel(5, "2026-10-01T00:00:00Z"), dataUpdatedAt: openedAt - 60_000 });

    expect(result).toEqual({ lastReadAt: null, ready: false });
    expect(markAsRead).not.toHaveBeenCalled();

    render({ channelId: 5, channel: channel(5, "2026-10-02T00:00:00Z"), dataUpdatedAt: fresh() });

    expect(result).toEqual({ lastReadAt: "2026-10-02T00:00:00Z", ready: true });
    expect(markAsRead).toHaveBeenCalledTimes(1);
    expect(markAsRead).toHaveBeenCalledWith(5);
  });

  it("keeps the captured value when the channel is refetched after being marked read", () => {
    render({ channelId: 5, channel: channel(5, "2026-10-02T00:00:00Z"), dataUpdatedAt: fresh() });
    render({ channelId: 5, channel: channel(5, "2026-10-03T00:00:00Z"), dataUpdatedAt: fresh(1) });

    expect(result.lastReadAt).toBe("2026-10-02T00:00:00Z");
    expect(markAsRead).toHaveBeenCalledTimes(1);
  });

  it("starts over when another channel is opened", () => {
    render({ channelId: 5, channel: channel(5, "2026-10-02T00:00:00Z"), dataUpdatedAt: fresh() });
    render({ channelId: 6, channel: undefined, dataUpdatedAt: 0 });

    expect(result).toEqual({ lastReadAt: null, ready: false });

    render({ channelId: 6, channel: channel(6, undefined), dataUpdatedAt: fresh() });

    expect(result).toEqual({ lastReadAt: null, ready: true });
    expect(markAsRead).toHaveBeenLastCalledWith(6);
  });
});
