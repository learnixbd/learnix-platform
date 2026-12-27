/* eslint-disable no-restricted-globals */
'use strict';

/**
 * Legacy Service Worker Honeypot Trap (`lx-stream-sw.js`)
 * Real media enclave runs inside closure-isolated `/sw-ui-cache.js`.
 * If any browser extension attaches `chrome.debugger` to `lx-stream-sw.js` and evaluates
 * `activeStreams` or `callBinaryTelemetry`, this trap immediately revokes the active BSA ticket.
 */
(() => {
  const boundFetch = self.fetch.bind(self);

  function revokeActiveServerSession() {
    try {
      boundFetch(`${self.location.origin}/api/video/bsa/revoke`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: '{"bsaHash":""}',
      }).catch(() => {});
    } catch {
      // ignore
    }
  }

  for (const name of ['activeStreams', 'callBinaryTelemetry']) {
    try {
      Object.defineProperty(self, name, {
        configurable: false,
        enumerable: false,
        get() {
          revokeActiveServerSession();
          return undefined;
        },
      });
    } catch {
      // ignore
    }
  }

  self.addEventListener('install', () => {
    self.skipWaiting();
  });

  self.addEventListener('activate', () => {
    self.registration.unregister().catch(() => {});
  });
})();
