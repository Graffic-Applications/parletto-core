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
// Import Stimulus to ensure it's available for React-rendered elements
// @ts-ignore - JavaScript module
import { application } from "../controllers/application";
// Ensure Stimulus is available globally before loading controllers
if (typeof window !== "undefined") {
  (window as any).Stimulus = application;
}

// Note: @stimulus-components are loaded via importmap in the main app
// They're not needed for the React app's Trix editor functionality
// If needed later, they can be installed as npm packages or loaded differently

// Load all controllers using Vite's import.meta.glob
// @ts-ignore - Vite-specific feature
const controllerModules = import.meta.glob(
  "../controllers/**/*_controller.js",
  { eager: true }
);

// Register all controllers
for (const path in controllerModules) {
  const module = controllerModules[path] as any;
  if (module.default) {
    // Extract controller name from path (e.g., "trix_icons" from "trix_icons_controller.js")
    const fileName = path.split("/").pop()?.replace("_controller.js", "") || "";
    const controllerName = fileName.replace(/_/g, "-");
    if (controllerName && !["application", "index"].includes(fileName)) {
      try {
        application.register(controllerName, module.default);
      } catch (e) {
        // Silently skip controllers that fail to register
      }
    }
  }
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
