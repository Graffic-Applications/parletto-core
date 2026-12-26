/**
 * PCORE-727: a pull to refresh refetches what coming back to the app does
 * (ForegroundRefresher's lists), plus the screen's own, and reconnects the
 * cable now if it is down.
 */
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  refreshPushedLists,
  refreshScreen,
} from "../../../app/javascript/react/components/layout/ForegroundRefresher";
import { reopenIfClosed } from "../../../app/javascript/react/lib/actioncable";

jest.mock("../../../app/javascript/react/lib/actioncable", () => ({
  getConsumer: jest.fn(),
  disconnectConsumer: jest.fn(),
  reopenIfClosed: jest.fn(),
}));

const invalidatedKeys = (queryClient: QueryClient) =>
  (queryClient.invalidateQueries as jest.Mock).mock.calls.map(
    ([filters]) => filters.queryKey
  );

describe("refreshScreen", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient();
    jest.spyOn(queryClient, "invalidateQueries");
    (reopenIfClosed as jest.Mock).mockClear();
  });

  it("invalidates ForegroundRefresher's keys, then the screen's", async () => {
    refreshPushedLists(queryClient);
    const pushed = invalidatedKeys(queryClient);
    expect(pushed).toContainEqual(["channels"]);
    (queryClient.invalidateQueries as jest.Mock).mockClear();

    await refreshScreen(queryClient, [["threads", 3]]);

    expect(invalidatedKeys(queryClient)).toEqual([...pushed, ["threads", 3]]);
    expect(reopenIfClosed).toHaveBeenCalledTimes(1);
  });

  it("settles once the screen's own query is back", async () => {
    let fetches = 0;
    let resolveFetch = () => {};
    const observer = new QueryObserver(queryClient, {
      queryKey: ["dashboard", 3],
      queryFn: () =>
        new Promise<number>((resolve) => {
          fetches += 1;
          resolveFetch = () => resolve(fetches);
        }),
    });
    // Shown on the screen, so invalidating refetches it
    const unsubscribe = observer.subscribe(() => {});
    resolveFetch();
    await new Promise((r) => setTimeout(r, 0));

    let settled = false;
    const refreshing = refreshScreen(queryClient, [["dashboard", 3]]).then(() => {
      settled = true;
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(fetches).toBe(2);
    expect(settled).toBe(false);

    resolveFetch();
    await refreshing;
    expect(settled).toBe(true);
    unsubscribe();
  });
});
