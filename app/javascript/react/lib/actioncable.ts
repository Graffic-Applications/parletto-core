import { createConsumer, Cable } from '@rails/actioncable';

let consumer: Cable | null = null;

// ActionCable notices a dropped connection by its missing pings and backs
// off between retries, up to half a minute. When the device's network comes
// back, reconnect now: the old socket belonged to the old network.
const reopenWhenOnline = () => {
  consumer?.connection.reopen();
};

// Chrome keeps a page it puts in the back/forward cache frozen with its
// WebSocket open, so the server would keep the user online and queue their
// broadcasts until the page is evicted (up to ten minutes). Close the socket
// when the page goes into the cache, and open a new one when it comes back:
// the subscriptions catch up as after any reconnect. A page that is not kept
// (persisted false) is discarded, and the browser closes its socket.
const closeWhenFrozen = (event: PageTransitionEvent) => {
  if (event.persisted) consumer?.connection.close();
};

const reopenWhenRestored = (event: PageTransitionEvent) => {
  if (event.persisted) consumer?.connection.reopen();
};

// A pull to refresh: a socket that is down may be waiting out a backoff of
// up to half a minute, so try again now. One open or connecting is left be.
export const reopenIfClosed = (): void => {
  if (consumer && !consumer.connection.isActive()) consumer.connection.reopen();
};

export const getConsumer = (): Cable => {
  if (!consumer) {
    consumer = createConsumer();
    window.addEventListener('online', reopenWhenOnline);
    window.addEventListener('pagehide', closeWhenFrozen);
    window.addEventListener('pageshow', reopenWhenRestored);
  }
  return consumer;
};

export const disconnectConsumer = (): void => {
  if (consumer) {
    window.removeEventListener('online', reopenWhenOnline);
    window.removeEventListener('pagehide', closeWhenFrozen);
    window.removeEventListener('pageshow', reopenWhenRestored);
    consumer.disconnect();
    consumer = null;
  }
};
