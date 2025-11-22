import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import RubyPlugin from 'vite-plugin-ruby';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [
    react({
      jsxRuntime: 'automatic',
    }),
    RubyPlugin(),
  ],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'app/javascript/react'),
      'utils': resolve(__dirname, 'app/javascript/utils'),
      'controllers': resolve(__dirname, 'app/javascript/controllers'),
      // Map importmap packages to npm packages
      'actioncable': '@rails/actioncable',
      // emoji-mart is loaded from CDN via importmap, skip it for now
      // Controllers that need it will fail gracefully
    },
  },
});

