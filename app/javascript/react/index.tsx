import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { registerShareServiceWorker } from './lib/utils/shareStash';
import { registerOfflineShell } from './lib/utils/offlineShell';

// The installed web app receives shares from other apps through it
registerShareServiceWorker();
// Signed in, the app opens offline from what it last loaded
registerOfflineShell();

const container = document.getElementById('react-root');
if (container) {
  const root = createRoot(container);
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

