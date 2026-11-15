import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "trix"; // Import Trix for custom element registration

// Configure Trix mention attribute globally before any editors initialize
if (typeof window !== "undefined" && window.Trix) {
  window.Trix.config.textAttributes.mention = {
    tagName: "span",
    className: "mention",
    inheritable: false,
  };
}
import App from "../react/App";
import { installShellBack } from "../react/lib/utils/shellBack";

installShellBack();

const container = document.getElementById("react-root");
if (container) {
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
