/**
 * Load path as a new page, dropping all client state (queries, contexts,
 * subscriptions). Its own module so tests can mock the navigation.
 */
export const loadPage = (path: string) => {
  window.location.href = path;
};

/** Load the page again from the server, on the same URL */
export const reloadPage = () => {
  window.location.reload();
};
