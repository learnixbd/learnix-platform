(function () {
  'use strict';
  if (typeof window === 'undefined') return;
  try {
    Object.defineProperty(window, '__LX_SB_ALIVE__', {
      value: 1,
      writable: false,
      configurable: false,
    });
  } catch (_) {
    window.__LX_SB_ALIVE__ = 1;
  }
})();
