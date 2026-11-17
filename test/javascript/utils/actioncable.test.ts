/**
 * The cable reconnects as soon as the device is back online, rather than
 * after ActionCable's backoff (up to half a minute), and it closes while the
 * page sits in the back/forward cache.
 */
import { createConsumer } from "@rails/actioncable";
import { disconnectConsumer, getConsumer } from "../../../app/javascript/react/lib/actioncable";

jest.mock("@rails/actioncable", () => ({ createConsumer: jest.fn() }));

describe("actioncable consumer", () => {
  const reopen = jest.fn();
  const close = jest.fn();
  const disconnect = jest.fn();

  beforeEach(() => {
    reopen.mockReset();
    close.mockReset();
    (createConsumer as jest.Mock).mockReset().mockReturnValue({
      connection: { reopen, close },
      disconnect,
    });
  });

  afterEach(() => disconnectConsumer());

  it("reopens the connection when the device comes back online", () => {
    getConsumer();
    window.dispatchEvent(new Event("online"));
    expect(reopen).toHaveBeenCalledTimes(1);
  });

  it("stops listening once the consumer is dropped", () => {
    getConsumer();
    disconnectConsumer();
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(pageTransition("pagehide", true));
    window.dispatchEvent(pageTransition("pageshow", true));
    expect(reopen).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  // Chrome keeps a page in the back/forward cache with its WebSocket open, so
  // the server would keep the user online until the page is evicted.
  describe("back/forward cache", () => {
    it("closes the connection, still allowed to reconnect, when the page goes into the cache", () => {
      getConsumer();
      window.dispatchEvent(pageTransition("pagehide", true));
      expect(close).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledWith();
      expect(reopen).not.toHaveBeenCalled();
    });

    it("reopens the connection when the page comes back from the cache", () => {
      getConsumer();
      window.dispatchEvent(pageTransition("pagehide", true));
      window.dispatchEvent(pageTransition("pageshow", true));
      expect(reopen).toHaveBeenCalledTimes(1);
    });

    it("leaves the connection alone on a page load or a page being discarded", () => {
      getConsumer();
      window.dispatchEvent(pageTransition("pageshow", false));
      window.dispatchEvent(pageTransition("pagehide", false));
      expect(close).not.toHaveBeenCalled();
      expect(reopen).not.toHaveBeenCalled();
    });
  });
});

// jsdom has no PageTransitionEvent constructor.
function pageTransition(type: "pagehide" | "pageshow", persisted: boolean): Event {
  return Object.assign(new Event(type), { persisted });
}
