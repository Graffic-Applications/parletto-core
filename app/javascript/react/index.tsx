import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { registerShareServiceWorker } from './lib/utils/shareStash';

// The installed web app receives shares from other apps through it
registerShareServiceWorker();

const container = document.getElementById('react-root');
if (container) {
  const root = createRoot(container);
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

