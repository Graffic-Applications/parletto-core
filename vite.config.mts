import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import RubyPlugin from "vite-plugin-ruby";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

// Enable HTTPS in development if certs exist
const httpsConfig = fs.existsSync(resolve(__dirname, "localhost-key.pem"))
  ? {
      key: fs.readFileSync(resolve(__dirname, "localhost-key.pem")),
      cert: fs.readFileSync(resolve(__dirname, "localhost.pem")),
    }
  : undefined;

export default defineConfig({
  server: {
    https: httpsConfig,
  },
  plugins: [
    react({
      jsxRuntime: "automatic",
    }),
    RubyPlugin(),
  ],
  resolve: {
    alias: {
      "@": resolve(__dirname, "app/javascript/react"),
      utils: resolve(__dirname, "app/javascript/utils"),
      controllers: resolve(__dirname, "app/javascript/controllers"),
      // Map importmap packages to npm packages
      actioncable: "@rails/actioncable",
      // emoji-mart is loaded from CDN via importmap, skip it for now
      // Controllers that need it will fail gracefully
    },
  },
});
