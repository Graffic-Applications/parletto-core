declare module "@rails/actioncable" {
  export interface Subscription {
    perform(action: string, data?: Record<string, unknown>): void;
    unsubscribe(): void;
  }

  export interface SubscriptionCallbacks {
    connected?: () => void;
    disconnected?: () => void;
    rejected?: () => void;
    received?: (data: unknown) => void;
  }

  export interface Subscriptions {
    create(
      channel: string | { channel: string; [key: string]: unknown },
      callbacks?: SubscriptionCallbacks
    ): Subscription;
  }

  export interface Connection {
    isOpen(): boolean;
    // Open or connecting
    isActive(): boolean;
    close(options?: { allowReconnect?: boolean }): void;
    reopen(): void;
  }

  export interface Cable {
    subscriptions: Subscriptions;
    connection: Connection;
    disconnect(): void;
  }

  export function createConsumer(url?: string): Cable;
}
