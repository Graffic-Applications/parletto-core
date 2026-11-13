import { useEffect, useRef } from 'react';
import { Cable, Subscription } from '@rails/actioncable';
import { getConsumer } from '../actioncable';

export interface UseActionCableOptions {
  channel: string;
  onConnected?: (subscription: Subscription) => void;
  onDisconnected?: () => void;
  onRejected?: () => void;
  onReceived?: (data: unknown) => void;
  params?: Record<string, unknown>;
}

export const useActionCable = (options: UseActionCableOptions): Subscription | null => {
  const { channel, onConnected, onDisconnected, onRejected, onReceived, params } = options;
  const subscriptionRef = useRef<Subscription | null>(null);
  const consumerRef = useRef<Cable | null>(null);
  
  // Store callbacks in refs so they don't trigger re-subscriptions
  const callbacksRef = useRef({ onConnected, onDisconnected, onRejected, onReceived });
  callbacksRef.current = { onConnected, onDisconnected, onRejected, onReceived };
  
  // Serialize params for dependency comparison
  const paramsString = params ? JSON.stringify(params) : undefined;

  useEffect(() => {
    const consumer = getConsumer();
    consumerRef.current = consumer;

    const subscription = consumer.subscriptions.create(
      {
        channel,
        ...params,
      },
      {
        connected: () => {
          console.log(`WebSocket connected to ${channel}`);
          callbacksRef.current.onConnected?.(subscription);
        },
        disconnected: () => {
          console.log(`WebSocket disconnected from ${channel}`);
          callbacksRef.current.onDisconnected?.();
        },
        rejected: () => {
          console.log(`WebSocket connection rejected for ${channel}`);
          callbacksRef.current.onRejected?.();
        },
        received: (data: unknown) => {
          callbacksRef.current.onReceived?.(data);
        },
      }
    );

    subscriptionRef.current = subscription;

    return () => {
      if (subscription) {
        subscription.unsubscribe();
      }
    };
  }, [channel, paramsString]);

  return subscriptionRef.current;
};

