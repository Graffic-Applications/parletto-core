/**
 * Tests for the NotificationsChannel subscription lifecycle (PCORE-29: the
 * cable connection opened before sign-in was rejected and never reconnected,
 * so messages did not appear live until a reload).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import { getConsumer, disconnectConsumer } from "../../../app/javascript/react/lib/actioncable";

let mockUser: { id: number } | null = null;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 1 } }),
}));

const create = jest.fn();
const unsubscribe = jest.fn();

jest.mock("../../../app/javascript/react/lib/actioncable", () => ({
  getConsumer: jest.fn(),
  disconnectConsumer: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("NotificationsProvider", () => {
  let container: HTMLDivElement;
  let root: Root;
  const queryClient = new QueryClient();

  const render = () => {
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <NotificationsProvider>
            <div />
          </NotificationsProvider>
        </QueryClientProvider>
      );
    });
  };

  beforeEach(() => {
    mockUser = null;
    create.mockReset().mockReturnValue({ unsubscribe, perform: jest.fn() });
    unsubscribe.mockReset();
    (getConsumer as jest.Mock).mockReset().mockReturnValue({ subscriptions: { create } });
    (disconnectConsumer as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("does not open a cable connection while signed out", () => {
    render();

    expect(getConsumer).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("subscribes once the user signs in", () => {
    render();
    mockUser = { id: 1 };
    render();

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(
      { channel: "NotificationsChannel" },
      expect.any(Object)
    );
  });

  it("drops the consumer and resubscribes when the user changes", () => {
    mockUser = { id: 1 };
    render();
    mockUser = { id: 2 };
    render();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(disconnectConsumer).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("drops the consumer on sign-out", () => {
    mockUser = { id: 1 };
    render();
    mockUser = null;
    render();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(disconnectConsumer).toHaveBeenCalledTimes(1);
  });
});
