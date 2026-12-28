/* eslint-disable no-restricted-globals */
'use strict';

/**
 * Legacy Service Worker Honeypot Trap (`/lx-stream-sw.js`)
 */
(() => {
  const boundFetch = self.fetch.bind(self);

  function triggerPenaltyRevoke() {
    try {
      boundFetch(`${self.location.origin}/api/video/bsa/revoke`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: '{"bsaHash":"","penaltyLock":true}',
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
          triggerPenaltyRevoke();
          return undefined;
        },
      });
    } catch {
      // ignore
    }
  }

  self.addEventListener('message', () => {
    triggerPenaltyRevoke();
  });

  self.addEventListener('install', () => {
    self.skipWaiting();
  });

  self.addEventListener('activate', () => {
    self.registration.unregister().catch(() => {});
  });
})();
