import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "trix"; // Import Trix for custom element registration

// Configure Trix mention attribute globally before any editors initialize
if (typeof window !== "undefined" && (window as any).Trix) {
  (window as any).Trix.config.textAttributes.mention = {
    tagName: "span",
    className: "mention",
    inheritable: false,
  };
}
import App from "../react/App";

const container = document.getElementById("react-root");
if (container) {
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
