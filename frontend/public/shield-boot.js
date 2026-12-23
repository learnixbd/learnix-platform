(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var ua = String((navigator && navigator.userAgent) || '');
  if (ua.indexOf('LearnixAndroid') !== -1 || window.Capacitor) return;

  var origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  var fnToString = Function.prototype.toString;
  var hasOwn = Object.prototype.hasOwnProperty;
  var lockedReason = null;
  var lockOverlay = null;
  var guardSentinel = null;
  var guardStyleEl = null;
  var lastRightDownAt = 0;
  var lastRightDownX = 0;
  var lastRightDownY = 0;
  var lastContextMenuAt = 0;
  var swallowedRightClickCount = 0;

  // Built-in non-constructor methods & getters NEVER have a `prototype` property in V8/SpiderMonkey/JSC,
  // even when an extension masks Function.prototype.toString via a WeakMap returning "[native code]".
  function isGenuineNativeMethod(fn, expectedName) {
    if (typeof fn !== 'function') return false;
    try {
      if ('prototype' in fn || Object.getOwnPropertyDescriptor(fn, 'prototype') !== undefined) {
        return false;
      }
      if (typeof expectedName === 'string' && fn.name !== expectedName) {
        return false;
      }
      if (Array.isArray(expectedName) && expectedName.indexOf(fn.name) === -1) {
        return false;
      }
      var src = fnToString.call(fn);
      return src.indexOf('[native code]') !== -1;
    } catch (_) {
      return false;
    }
  }

  function isToStringTampered() {
    try {
      var ts = Function.prototype.toString;
      if (!isGenuineNativeMethod(ts, 'toString')) {
        return true;
      }
      // Concise methods / Proxies wrapping Function.prototype.toString produce extra stack frames or extension URLs
      var threw = false;
      try {
        ts.call(null);
      } catch (err) {
        threw = true;
        var stack = String((err && err.stack) || '');
        if (
          stack.indexOf('chrome-extension://') !== -1 ||
          stack.indexOf('moz-extension://') !== -1 ||
          stack.indexOf('safari-web-extension://') !== -1
        ) {
          return true;
        }
        var frameLines = stack.split('\n').slice(1).join('\n');
        var toStringFrames = frameLines.match(/\btoString\b/g);
        if (toStringFrames && toStringFrames.length >= 2) {
          return true;
        }
      }
      if (!threw) return true;
    } catch (_) {
      return true;
    }
    return false;
  }

  function checkCrossRealmIntegrity() {
    try {
      var parent = document.head || document.documentElement;
      if (!parent) return null;
      var ifr = document.createElement('iframe');
      ifr.setAttribute('aria-hidden', 'true');
      ifr.tabIndex = -1;
      ifr.style.cssText = 'display:none!important;width:0!important;height:0!important;border:0!important;position:fixed!important;';
      parent.appendChild(ifr);
      var verdict = null;
      try {
        // Bypass HTMLIFrameElement.prototype.contentWindow getter hooks by using contentDocument.defaultView
        var cleanDoc = ifr.contentDocument;
        var cleanWin = cleanDoc && cleanDoc.defaultView;
        if (cleanWin && cleanWin.Function && cleanWin.Function.prototype) {
          var cleanTs = cleanWin.Function.prototype.toString;
          if ('prototype' in cleanTs) {
            verdict = 'Cross-frame prototype tamper extension detected';
          } else {
            var realToStringSrc = cleanTs.call(window.Function.prototype.toString);
            if (realToStringSrc.indexOf('[native code]') === -1) {
              verdict = 'Stealth native-masking extension detected';
            }
          }
        }
      } finally {
        if (ifr.parentNode) ifr.parentNode.removeChild(ifr);
      }
      return verdict;
    } catch (_) {
      return null;
    }
  }

  function ensureSentinel() {
    var rootNode = document.head || document.documentElement;
    if (rootNode && (!guardStyleEl || !guardStyleEl.isConnected)) {
      var st = document.createElement('style');
      st.setAttribute('data-lx-guard-style', '1');
      // Intentionally without !important so any global `* { user-select: text !important }` extension overrides it and trips the optical canary
      st.textContent = '[data-lx-guard="1"]{-webkit-user-select:none;user-select:none;}';
      guardStyleEl = st;
      rootNode.appendChild(st);
    }

    var bodyOrRoot = document.body || document.documentElement;
    if (bodyOrRoot && (!guardSentinel || !guardSentinel.isConnected)) {
      var el = document.createElement('div');
      el.setAttribute('data-lx-guard', '1');
      el.setAttribute('aria-hidden', 'true');
      el.setAttribute('oncontextmenu', 'return false');
      el.setAttribute('oncopy', 'return false');
      el.setAttribute('onselectstart', 'return false');
      el.textContent = 'lx';
      el.style.cssText =
        'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1;';
      guardSentinel = el;
      bodyOrRoot.appendChild(el);
    }
  }

  function detectBypassExtension() {
    // 1. Direct global markers dropped by legacy bypass extensions
    try {
      if (
        '__copyEnablePatched' in window ||
        Object.getOwnPropertyDescriptor(window, '__copyEnablePatched') ||
        '__allowCopy__' in window ||
        '_copy_enable_' in window ||
        '__rightToCopy__' in window
      ) {
        return 'Browser bypass extension detected';
      }
    } catch (_) {}

    // 2. Deep engine-level check on Function.prototype.toString (defeats WeakMap [native code] spoofing in Copy Enable v1.5+)
    if (isToStringTampered()) {
      return 'Stealth prototype-masking extension detected';
    }

    // 3. Built-in method & getter integrity checks (Copy Enable wraps eval, timers, console, outerWidth, contentWindow)
    try {
      if (window.eval && !isGenuineNativeMethod(window.eval, 'eval')) {
        return 'Script eval-hook extension detected';
      }
      if (
        (window.setTimeout && !isGenuineNativeMethod(window.setTimeout, 'setTimeout')) ||
        (window.setInterval && !isGenuineNativeMethod(window.setInterval, 'setInterval'))
      ) {
        return 'Timer-hook bypass extension detected';
      }
      var addEv = window.EventTarget && window.EventTarget.prototype && window.EventTarget.prototype.addEventListener;
      if (addEv && !isGenuineNativeMethod(addEv, 'addEventListener')) {
        return 'Event listener tampering extension detected';
      }
      var iframeProto = window.HTMLIFrameElement && window.HTMLIFrameElement.prototype;
      if (iframeProto) {
        var cwDesc = Object.getOwnPropertyDescriptor(iframeProto, 'contentWindow');
        if (cwDesc && cwDesc.get && !isGenuineNativeMethod(cwDesc.get, ['get contentWindow', 'contentWindow', ''])) {
          return 'Iframe hook bypass extension detected';
        }
      }
      if (window.console) {
        var cClear = window.console.clear;
        var cTable = window.console.table;
        var cLog = window.console.log;
        if (
          (typeof cClear === 'function' && !cClear.__lx_noop__ && ('prototype' in cClear || hasOwn.call(cClear, 'prototype'))) ||
          (typeof cTable === 'function' && !cTable.__lx_noop__ && ('prototype' in cTable || hasOwn.call(cTable, 'prototype'))) ||
          (typeof cLog === 'function' && !cLog.__lx_noop__ && ('prototype' in cLog || hasOwn.call(cLog, 'prototype')))
        ) {
          return 'Console-probe blocker extension detected';
        }
      }
    } catch (_) {}

    // 4. Blob constructor & WebWorker anti-debugger injection size canary (CSP-safe, 0ms synchronous)
    try {
      if (window.Blob) {
        if (window.Blob.prototype && window.Blob.prototype.constructor !== window.Blob) {
          return 'Blob-hook bypass extension detected';
        }
        var probeBlob = new window.Blob(['if(0){debugger;}'], { type: 'text/javascript' });
        if (probeBlob.size !== 16) {
          return 'Worker-patching bypass extension detected';
        }
      }
    } catch (_) {}

    // 5. Timer debugger-trap return-0 canary (never executes, CSP-safe, catches Copy Enable wrapTimer returning 0)
    try {
      if (typeof window.setTimeout === 'function') {
        var deadTrap = function () {
          var k = 0;
          if (k === 9) {
            debugger;
          }
        };
        var tid = window.setTimeout(deadTrap, 60000);
        if (typeof tid === 'number' && tid <= 0) {
          return 'Anti-protection timer extension detected';
        }
        window.clearTimeout(tid);
      }
    } catch (_) {}

    // 6. outerWidth / outerHeight descriptor & innerWidth coupling probe (defeats arrow/concise/Proxy spoofing)
    try {
      var ow = Object.getOwnPropertyDescriptor(window, 'outerWidth');
      var oh = Object.getOwnPropertyDescriptor(window, 'outerHeight');
      if (
        (ow && ow.get && !isGenuineNativeMethod(ow.get, ['get outerWidth', 'outerWidth', ''])) ||
        (oh && oh.get && !isGenuineNativeMethod(oh.get, ['get outerHeight', 'outerHeight', '']))
      ) {
        return 'DevTools size-spoofing extension detected';
      }
      var iwDesc = Object.getOwnPropertyDescriptor(window, 'innerWidth');
      if (iwDesc && iwDesc.get && iwDesc.configurable) {
        var innerReads = 0;
        Object.defineProperty(window, 'innerWidth', {
          get: function () {
            innerReads += 1;
            return iwDesc.get.call(window);
          },
          configurable: true,
        });
        try {
          void window.outerWidth;
        } finally {
          Object.defineProperty(window, 'innerWidth', iwDesc);
        }
        if (innerReads > 0) {
          return 'Viewport-spoofing inspect extension detected';
        }
      }
    } catch (_) {}

    // 7. Synthetic event & inline handler integrity canary
    try {
      var canary = document.createElement('div');
      var menuFired = false;
      var copyFired = false;
      canary.addEventListener('contextmenu', function (ev) {
        menuFired = true;
        ev.preventDefault();
      });
      canary.addEventListener('copy', function (ev) {
        copyFired = true;
        ev.preventDefault();
      });
      var ev1 = new Event('contextmenu', { bubbles: true, cancelable: true });
      var ev2 = new Event('copy', { bubbles: true, cancelable: true });
      canary.dispatchEvent(ev1);
      canary.dispatchEvent(ev2);
      if (!menuFired || !copyFired || !ev1.defaultPrevented || !ev2.defaultPrevented) {
        return 'Context-menu / copy bypass extension detected';
      }

      var noop = function () {
        return false;
      };
      canary.oncontextmenu = noop;
      canary.oncopy = noop;
      if (canary.oncontextmenu !== noop || canary.oncopy !== noop) {
        return 'DOM handler bypass extension detected';
      }
    } catch (_) {}

    // 8. AdoptedStyleSheets, injected <style>, and computed `user-select` optical canary (catches MAIN + ISOLATED world CSS unlockers)
    try {
      if ('adoptedStyleSheets' in document && Array.isArray(document.adoptedStyleSheets)) {
        for (var a = 0; a < document.adoptedStyleSheets.length; a++) {
          var sheet = document.adoptedStyleSheets[a];
          if (!sheet) continue;
          try {
            var rules = sheet.cssRules || [];
            for (var r = 0; r < rules.length; r++) {
              var ruleTxt = String(rules[r].cssText || '').replace(/\s+/g, '').toLowerCase();
              if (ruleTxt.indexOf('user-select:text!important') !== -1) {
                return 'Adopted-stylesheet bypass extension detected';
              }
            }
          } catch (_) {}
        }
      }

      var styles = document.querySelectorAll('style');
      for (var s = 0; s < styles.length; s++) {
        if (styles[s] === guardStyleEl) continue;
        var txt = String(styles[s].textContent || '').replace(/\s+/g, '').toLowerCase();
        if (
          txt.indexOf('user-select:text!important') !== -1 &&
          (txt.indexOf('*') !== -1 || txt.indexOf(':where(') !== -1)
        ) {
          return 'Style-override bypass extension detected';
        }
      }

      if (guardSentinel && guardSentinel.isConnected && guardStyleEl && guardStyleEl.isConnected) {
        if (!guardSentinel.hasAttribute('oncontextmenu') || !guardSentinel.hasAttribute('oncopy')) {
          return 'DOM security-stripping extension detected';
        }
        var cs = window.getComputedStyle(guardSentinel);
        var us = String((cs && (cs.userSelect || cs.webkitUserSelect)) || '').toLowerCase();
        if (us === 'text' || us === 'all') {
          return 'Global user-select unlocker extension detected';
        }
      }
    } catch (_) {}

    return null;
  }

  function purgeActiveMediaAndSheets() {
    try {
      if ('adoptedStyleSheets' in document) {
        document.adoptedStyleSheets = [];
      }
    } catch (_) {}
    try {
      var mediaEls = document.querySelectorAll('video, audio');
      for (var i = 0; i < mediaEls.length; i++) {
        var m = mediaEls[i];
        try {
          m.pause();
          m.removeAttribute('src');
          m.load();
        } catch (_) {}
      }
    } catch (_) {}
  }

  function renderLockdownOverlay() {
    if (!document.documentElement) return;
    purgeActiveMediaAndSheets();
    try {
      var root = document.getElementById('root');
      if (root) {
        root.innerHTML = '';
        root.style.display = 'none';
      }
    } catch (_) {}

    if (lockOverlay && lockOverlay.isConnected) return;

    var wrap = document.createElement('div');
    wrap.setAttribute('data-lx-lockdown', '1');
    wrap.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:2147483647',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'padding:24px',
      'background:radial-gradient(circle at top,#17133a 0%,#060918 70%)',
      'color:#f8fafc',
      'font-family:Inter,system-ui,-apple-system,sans-serif',
      'text-align:center',
      'user-select:none',
      '-webkit-user-select:none',
    ].join(';');

    var card = document.createElement('div');
    card.style.cssText = [
      'max-width:440px',
      'width:100%',
      'background:rgba(15,23,42,0.92)',
      'border:1px solid rgba(139,92,246,0.35)',
      'border-radius:24px',
      'padding:32px 26px',
      'box-shadow:0 25px 60px rgba(0,0,0,0.65)',
    ].join(';');

    var badge = document.createElement('div');
    badge.style.cssText = [
      'width:56px',
      'height:56px',
      'margin:0 auto 18px',
      'border-radius:18px',
      'background:linear-gradient(135deg,#4f46e5,#7c3aed)',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'font-size:24px',
      'font-weight:800',
      'color:#ffffff',
    ].join(';');
    badge.textContent = '!';

    var title = document.createElement('h1');
    title.style.cssText = 'margin:0 0 10px;font-size:21px;font-weight:800;color:#ffffff;line-height:1.3;';
    title.textContent = 'Protected Learning Environment';

    var desc = document.createElement('p');
    desc.style.cssText = 'margin:0 0 22px;font-size:13.5px;line-height:1.65;color:#cbd5e1;';
    desc.textContent =
      'Please disable browser inspect / copy-unlocker extensions (such as Copy Enable or Allow Copy) and close Developer Tools, then reload Learnix to continue.';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.style.cssText = [
      'width:100%',
      'padding:13px 18px',
      'border:0',
      'border-radius:14px',
      'background:linear-gradient(135deg,#4f46e5,#7c3aed)',
      'color:#ffffff',
      'font-size:14px',
      'font-weight:700',
      'cursor:pointer',
    ].join(';');
    btn.textContent = 'Reload Page';
    btn.onclick = function () {
      window.location.reload();
    };

    card.appendChild(badge);
    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(btn);
    wrap.appendChild(card);

    lockOverlay = wrap;
    (document.body || document.documentElement).appendChild(wrap);
  }

  function triggerGlobalLockdown(reason) {
    if (!lockedReason) {
      lockedReason = reason || 'Security policy violation';
      try {
        Object.defineProperty(window, '__LEARNIX_SHIELD_TRIPPED__', {
          value: lockedReason,
          writable: false,
          configurable: false,
        });
      } catch (_) {
        window.__LEARNIX_SHIELD_TRIPPED__ = lockedReason;
      }
      try {
        window.dispatchEvent(new CustomEvent('learnix:tamper', { detail: { reason: lockedReason } }));
      } catch (_) {}
      try {
        if (origFetch) {
          origFetch('/api/video/bsa/revoke', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ bsaHash: '' }),
          }).catch(function () {});
        }
      } catch (_) {}
    }
    renderLockdownOverlay();
  }

  try {
    Object.defineProperty(window, '__LEARNIX_TRIGGER_LOCKDOWN__', {
      value: triggerGlobalLockdown,
      writable: false,
      configurable: false,
    });
  } catch (_) {
    window.__LEARNIX_TRIGGER_LOCKDOWN__ = triggerGlobalLockdown;
  }

  function isEditableTarget(target) {
    if (!target || typeof target !== 'object') return false;
    var el = target.nodeType === 1 ? target : target.parentElement;
    if (!el) return false;
    var tag = String(el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA') return true;
    if (el.isContentEditable) return true;
    return Boolean(el.closest && el.closest('input, textarea, [contenteditable="true"]'));
  }

  // Run immediate pre-React integrity check BEFORE attempting any cleanup so tampered descriptors cannot hide
  ensureSentinel();
  var immediateHit = detectBypassExtension() || checkCrossRealmIntegrity();
  if (immediateHit) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        triggerGlobalLockdown(immediateHit);
      });
    }
    triggerGlobalLockdown(immediateHit);
  }

  // Detect capture-phase `isTrusted` event-swallowing extensions via pointer/mouse right-click correlation
  window.addEventListener(
    'mousedown',
    function (e) {
      if (e && e.isTrusted && e.button === 2) {
        lastRightDownAt = Date.now();
        lastRightDownX = e.clientX || 0;
        lastRightDownY = e.clientY || 0;
      }
    },
    true
  );

  window.addEventListener(
    'mouseup',
    function (e) {
      if (!e || !e.isTrusted || e.button !== 2 || lockedReason) return;
      var downAt = lastRightDownAt;
      var dx = Math.abs((e.clientX || 0) - lastRightDownX);
      var dy = Math.abs((e.clientY || 0) - lastRightDownY);
      if (downAt > 0 && Date.now() - downAt < 550 && dx < 6 && dy < 6) {
        window.setTimeout(function () {
          if (lockedReason) return;
          if (document.hasFocus && !document.hasFocus()) return;
          if (lastContextMenuAt < downAt - 15) {
            swallowedRightClickCount += 1;
            if (swallowedRightClickCount >= 2) {
              triggerGlobalLockdown('Trusted-event interception extension detected');
            }
          }
        }, 90);
      }
    },
    true
  );

  // Block right-click & non-input copy/drag at capture phase
  window.addEventListener(
    'contextmenu',
    function (e) {
      lastContextMenuAt = Date.now();
      swallowedRightClickCount = 0;
      e.preventDefault();
      e.stopPropagation();
      return false;
    },
    true
  );

  ['copy', 'cut', 'dragstart'].forEach(function (evName) {
    window.addEventListener(
      evName,
      function (e) {
        if (!isEditableTarget(e.target)) {
          e.preventDefault();
          e.stopPropagation();
          return false;
        }
      },
      true
    );
  });

  // Block Inspect / DevTools / View-Source / Save shortcuts
  window.addEventListener(
    'keydown',
    function (e) {
      var key = String(e.key || '').toLowerCase();
      var code = e.keyCode || e.which || 0;
      var ctrlOrMeta = Boolean(e.ctrlKey || e.metaKey);
      var macInspect = Boolean(
        e.metaKey && e.altKey && (key === 'i' || key === 'j' || key === 'c' || key === 'u' || key === 'k')
      );
      var winInspect = Boolean(
        ctrlOrMeta && e.shiftKey && (key === 'i' || key === 'j' || key === 'c' || key === 'k')
      );
      var viewOrSave = Boolean(ctrlOrMeta && !e.shiftKey && (key === 'u' || key === 's'));
      if (key === 'f12' || code === 123 || macInspect || winInspect || viewOrSave) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (key === 'f12' || code === 123 || macInspect || winInspect) {
          triggerGlobalLockdown('Developer tools shortcut blocked');
        }
        return false;
      }
    },
    true
  );

  document.addEventListener('DOMContentLoaded', function () {
    ensureSentinel();
    var postDomHit = detectBypassExtension() || checkCrossRealmIntegrity();
    if (postDomHit) {
      triggerGlobalLockdown(postDomHit);
      return;
    }

    if (typeof MutationObserver !== 'undefined' && document.documentElement) {
      var mo = new MutationObserver(function () {
        if (lockedReason) {
          if (!lockOverlay || !lockOverlay.isConnected) {
            renderLockdownOverlay();
          }
          var root = document.getElementById('root');
          if (root && root.innerHTML !== '') {
            root.innerHTML = '';
            root.style.display = 'none';
          }
          return;
        }
        if (guardSentinel && guardSentinel.isConnected) {
          if (!guardSentinel.hasAttribute('oncontextmenu') || !guardSentinel.hasAttribute('oncopy')) {
            triggerGlobalLockdown('DOM security-stripping extension detected');
          }
        }
      });
      mo.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['oncontextmenu', 'oncopy', 'onselectstart'],
      });
    }
  });

  window.setInterval(function () {
    if (lockedReason) {
      renderLockdownOverlay();
      return;
    }
    ensureSentinel();
    var hit = detectBypassExtension();
    if (hit) {
      triggerGlobalLockdown(hit);
    }
  }, 1400);
})();
