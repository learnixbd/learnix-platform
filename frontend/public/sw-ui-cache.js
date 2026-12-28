/* eslint-disable no-restricted-globals */
'use strict';

/**
 * Legacy Service Worker Honeypot Trap (`/sw-ui-cache.js`)
 * Real media enclave runs inside `/assets-manifest-sw.js`.
 * If any video-capture extension (`content.js`) registers `/sw-ui-cache.js` or sends `LX_PORT_INIT`,
 * this trap triggers a 15-minute server penalty lock, locks down open tabs, and unregisters itself.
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
    try {
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((list) => {
          for (const c of list) {
            try {
              c.postMessage({
                t: 'LX_SW_LOCKDOWN',
                reason: 'Video-capture extension enclave registration detected',
              });
            } catch {
              // ignore
            }
          }
        })
        .catch(() => {});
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

  self.addEventListener('message', (event) => {
    const port = event.ports && event.ports[0];
    if (port) {
      try {
        port.postMessage({ t: 'LX_TAMPER', reason: 'Legacy worker honeypot triggered' });
        port.close();
      } catch {
        // ignore
      }
    }
    triggerPenaltyRevoke();
  });

  self.addEventListener('install', () => {
    self.skipWaiting();
  });

  self.addEventListener('activate', () => {
    self.registration.unregister().catch(() => {});
  });
})();
