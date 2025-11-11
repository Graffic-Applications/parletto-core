/**
 * Utility function to show toast notifications using the existing toast controller
 * @param {string} message - The message to display
 * @param {string} type - The type of toast: 'success', 'error', 'info', 'warning'
 */
export function showToast(message, type = "info") {
  // Get the Stimulus application instance from window (avoids circular dependency)
  const application = window.Stimulus;

  if (!application) {
    console.warn("Stimulus application not found, cannot show toast");
    return;
  }

  // Find the body element which has the toast controller attached
  const bodyElement = document.body;
  if (!bodyElement) {
    console.warn("Body element not found, cannot show toast");
    return;
  }

  // Get the toast controller instance from the Stimulus application
  const toastController = application.getControllerForElementAndIdentifier(
    bodyElement,
    "toast"
  );

  if (toastController) {
    toastController.show(message, type);
  } else {
    console.warn("Toast controller not found on body element");
  }
}
