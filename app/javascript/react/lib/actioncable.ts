import { createConsumer, Cable } from '@rails/actioncable';

let consumer: Cable | null = null;

export const getConsumer = (): Cable => {
  if (!consumer) {
    consumer = createConsumer();
  }
  return consumer;
};

export const disconnectConsumer = (): void => {
  if (consumer) {
    consumer.disconnect();
    consumer = null;
  }
};

