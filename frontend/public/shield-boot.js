(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var ua = String((navigator && navigator.userAgent) || '');
  if (ua.indexOf('LearnixAndroid') !== -1 || window.Capacitor) return;

  var fnToString = Function.prototype.toString;
  var lockedReason = null;
  var lockOverlay = null;
  var guardSentinel = null;

  function isNativeFunction(fn) {
    if (typeof fn !== 'function') return false;
    try {
      var src = fnToString.call(fn);
      return src.indexOf('[native code]') !== -1;
    } catch (_) {
      return false;
    }
  }

  function restoreNativePrototypes() {
    try {
      var owDesc = Object.getOwnPropertyDescriptor(window, 'outerWidth');
      if (owDesc && owDesc.get && !isNativeFunction(owDesc.get) && owDesc.configurable) {
        delete window.outerWidth;
      }
      var ohDesc = Object.getOwnPropertyDescriptor(window, 'outerHeight');
      if (ohDesc && ohDesc.get && !isNativeFunction(ohDesc.get) && ohDesc.configurable) {
        delete window.outerHeight;
      }
    } catch (_) {}

    var inlineProps = ['oncopy', 'oncut', 'onpaste', 'oncontextmenu', 'onselectstart', 'ondragstart'];
    var targets = [
      window.Document && window.Document.prototype,
      window.HTMLElement && window.HTMLElement.prototype,
      window,
    ];
    for (var i = 0; i < inlineProps.length; i++) {
      var prop = inlineProps[i];
      for (var j = 0; j < targets.length; j++) {
        var t = targets[j];
        if (!t) continue;
        try {
          var d = Object.getOwnPropertyDescriptor(t, prop);
          if (d && d.get && !isNativeFunction(d.get) && d.configurable) {
            delete t[prop];
          }
        } catch (_) {}
      }
    }
  }

  function detectBypassExtension() {
    // 1. Direct global markers dropped by Copy Enable and similar MAIN-world extensions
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

    // 2. EventTarget.prototype.addEventListener native integrity + behavioral canary
    try {
      var addEv = window.EventTarget && window.EventTarget.prototype && window.EventTarget.prototype.addEventListener;
      if (addEv && !isNativeFunction(addEv)) {
        var addSrc = '';
        try { addSrc = fnToString.call(addEv); } catch (_) {}
        if (addSrc.indexOf('contextmenu') !== -1 || addSrc.indexOf('selectstart') !== -1 || addSrc.indexOf('EVENTS') !== -1) {
          return 'Event listener tampering extension detected';
        }
      }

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

      // 3. Inline handler descriptor integrity (Copy Enable overrides oncontextmenu/oncopy getter to null)
      var noop = function () { return false; };
      canary.oncontextmenu = noop;
      canary.oncopy = noop;
      if (canary.oncontextmenu !== noop || canary.oncopy !== noop) {
        return 'DOM handler bypass extension detected';
      }
    } catch (_) {}

    // 4. Function constructor anti-debugger stripper detection (Copy Enable strips /\bdebugger\b/g even inside string literals)
    try {
      if (window.Function && !isNativeFunction(window.Function)) {
        var fnCheck = new window.Function('return "debugger";');
        if (fnCheck() !== 'debugger') {
          return 'Anti-protection script extension detected';
        }
      }
    } catch (_) {}

    // 5. Spoofed outerWidth / outerHeight getter detection
    try {
      var ow = Object.getOwnPropertyDescriptor(window, 'outerWidth');
      var oh = Object.getOwnPropertyDescriptor(window, 'outerHeight');
      if ((ow && ow.get && !isNativeFunction(ow.get)) || (oh && oh.get && !isNativeFunction(oh.get))) {
        return 'DevTools size-spoofing extension detected';
      }
    } catch (_) {}

    // 6. ISOLATED-world / DOM-mutating extension detection via hidden attribute sentinel & injected styles
    try {
      if (guardSentinel && guardSentinel.isConnected) {
        if (!guardSentinel.hasAttribute('oncontextmenu') || !guardSentinel.hasAttribute('oncopy')) {
          return 'DOM security-stripping extension detected';
        }
      }
      var styles = document.querySelectorAll('style');
      for (var s = 0; s < styles.length; s++) {
        var txt = (styles[s].textContent || '').replace(/\s+/g, '').toLowerCase();
        if (
          txt.indexOf('*,*::before,*::after{-webkit-user-select:text!important;user-select:text!important') !== -1 ||
          txt.indexOf('*{-webkit-user-select:text!important;user-select:text!important') !== -1
        ) {
          return 'Style-override bypass extension detected';
        }
      }
    } catch (_) {}

    return null;
  }

  function renderLockdownOverlay(reason) {
    if (!document.documentElement) return;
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
      window.__LEARNIX_SHIELD_TRIPPED__ = lockedReason;
      try {
        window.dispatchEvent(new CustomEvent('learnix:tamper', { detail: { reason: lockedReason } }));
      } catch (_) {}
      try {
        fetch('/api/video/bsa/revoke', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bsaHash: '' }),
        }).catch(function () {});
      } catch (_) {}
    }
    renderLockdownOverlay(lockedReason);
  }

  window.__LEARNIX_TRIGGER_LOCKDOWN__ = triggerGlobalLockdown;

  function ensureSentinel() {
    if (guardSentinel && guardSentinel.isConnected) return;
    if (!document.body && !document.documentElement) return;
    var el = document.createElement('div');
    el.setAttribute('data-lx-guard', '1');
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('oncontextmenu', 'return false');
    el.setAttribute('oncopy', 'return false');
    el.setAttribute('onselectstart', 'return false');
    el.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;z-index:-1;';
    guardSentinel = el;
    (document.body || document.documentElement).appendChild(el);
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

  // Attempt prototype restoration first, then run immediate check
  restoreNativePrototypes();
  var immediateHit = detectBypassExtension();
  if (immediateHit) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        triggerGlobalLockdown(immediateHit);
      });
    }
    triggerGlobalLockdown(immediateHit);
  }

  // Block right-click & non-input copy/drag at capture phase
  window.addEventListener(
    'contextmenu',
    function (e) {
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
      var macInspect = Boolean(e.metaKey && e.altKey && (key === 'i' || key === 'j' || key === 'c' || key === 'u' || key === 'k'));
      var winInspect = Boolean(ctrlOrMeta && e.shiftKey && (key === 'i' || key === 'j' || key === 'c' || key === 'k'));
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
    var postDomHit = detectBypassExtension();
    if (postDomHit) {
      triggerGlobalLockdown(postDomHit);
      return;
    }

    // Watch for delayed extension DOM mutations or attempts to remove the lockdown overlay
    if (typeof MutationObserver !== 'undefined' && document.documentElement) {
      var mo = new MutationObserver(function () {
        if (lockedReason) {
          if (!lockOverlay || !lockOverlay.isConnected) {
            renderLockdownOverlay(lockedReason);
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
      renderLockdownOverlay(lockedReason);
      return;
    }
    ensureSentinel();
    var hit = detectBypassExtension();
    if (hit) {
      triggerGlobalLockdown(hit);
    }
  }, 1500);
})();
