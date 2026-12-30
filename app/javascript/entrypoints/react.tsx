import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "trix"; // Import Trix for custom element registration
import { INLINE_CODE_ATTRIBUTE } from "../react/lib/utils/trixMarkdownShortcuts";

// Configure Trix mention attribute globally before any editors initialize
if (typeof window !== "undefined" && window.Trix) {
  window.Trix.config.textAttributes.mention = {
    tagName: "span",
    className: "mention",
    inheritable: false,
  };
  // `code` inside a line (PCORE-723); "code" is Trix's code block
  window.Trix.config.textAttributes.inlineCode = INLINE_CODE_ATTRIBUTE;
}
import App from "../react/App";
import { installShellBack } from "../react/lib/utils/shellBack";
import { installKeyboardInset } from "../react/lib/utils/keyboardInset";
import { registerOfflineShell } from "../react/lib/utils/offlineShell";
import { registerShareServiceWorker } from "../react/lib/utils/shareStash";

installShellBack();
installKeyboardInset();
// Signed in, the app opens offline from what it last loaded (PCORE-879)
registerOfflineShell();
// The installed web app receives shares from other apps through the same
// worker, signed in or not (PCORE-688). Registering it twice is harmless: the
// browser keeps the one registration for the script and scope.
registerShareServiceWorker();

const container = document.getElementById("react-root");
if (container) {
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
