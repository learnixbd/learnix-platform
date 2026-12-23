import React from 'react';
import ReactDOM from 'react-dom/client';
import 'katex/dist/katex.min.css';
import { initWebShield, isTamperActive } from './lib/webShield';
import App from './App';
import './index.css';

const blockedAtBoot = initWebShield();

if (!blockedAtBoot && !isTamperActive()) {
  const rootEl = document.getElementById('root');
  if (rootEl) {
    ReactDOM.createRoot(rootEl).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  }
}
