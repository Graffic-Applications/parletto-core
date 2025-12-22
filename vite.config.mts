import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import RubyPlugin from "vite-plugin-ruby";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

// Get dev host from environment (e.g., dev.parletto.com)
// Set via: DEV_HOST=dev.parletto.com bin/dev
const devHost = process.env.DEV_HOST;

// Enable HTTPS in development if certs exist
// BUT: Disable HTTPS when behind Cloudflare Tunnel (DEV_HOST is set)
// The tunnel handles TLS on the edge, and cloudflared has issues with
// WebSocket upgrades over HTTPS origins
const httpsConfig =
  !devHost && fs.existsSync(resolve(__dirname, "localhost-key.pem"))
    ? {
        key: fs.readFileSync(resolve(__dirname, "localhost-key.pem")),
        cert: fs.readFileSync(resolve(__dirname, "localhost.pem")),
      }
    : undefined;

export default defineConfig({
  server: {
    https: httpsConfig,
    // Always bind to 0.0.0.0 to accept connections from tunnel
    host: "0.0.0.0",
    // Configure HMR for Cloudflare Tunnel when DEV_HOST is set
    // - Server listens on port 3036 (default, via vite.json)
    // - Client connects to port 443 (Cloudflare Tunnel HTTPS port)
    // - Tunnel routes /vite-dev/* to localhost:3036
    hmr: devHost
      ? {
          host: devHost, // Client connects to this host
          protocol: "wss", // Use secure WebSocket
          clientPort: 443, // Client connects to port 443 (tunnel)
          // Note: Don't set 'port' - that's the server listen port
        }
      : undefined, // Let Vite auto-detect for localhost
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
