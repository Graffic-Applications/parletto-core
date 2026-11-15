/**
 * The cable reconnects as soon as the device is back online, rather than
 * after ActionCable's backoff (up to half a minute).
 */
import { createConsumer } from "@rails/actioncable";
import { disconnectConsumer, getConsumer } from "../../../app/javascript/react/lib/actioncable";

jest.mock("@rails/actioncable", () => ({ createConsumer: jest.fn() }));

describe("actioncable consumer", () => {
  const reopen = jest.fn();
  const disconnect = jest.fn();

  beforeEach(() => {
    reopen.mockReset();
    (createConsumer as jest.Mock).mockReset().mockReturnValue({
      connection: { reopen },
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
    expect(reopen).not.toHaveBeenCalled();
  });
});
