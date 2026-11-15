import { createConsumer, Cable } from '@rails/actioncable';

let consumer: Cable | null = null;

// ActionCable notices a dropped connection by its missing pings and backs
// off between retries, up to half a minute. When the device's network comes
// back, reconnect now: the old socket belonged to the old network.
const reopenWhenOnline = () => {
  consumer?.connection.reopen();
};

export const getConsumer = (): Cable => {
  if (!consumer) {
    consumer = createConsumer();
    window.addEventListener('online', reopenWhenOnline);
  }
  return consumer;
};

export const disconnectConsumer = (): void => {
  if (consumer) {
    window.removeEventListener('online', reopenWhenOnline);
    consumer.disconnect();
    consumer = null;
  }
};
