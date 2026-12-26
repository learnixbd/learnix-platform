(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // 1. CSP-compliant synchronous theme restoration before first paint
  try {
    var savedTheme = window.localStorage.getItem('learnix_theme') === 'dark' ? 'dark' : 'light';
    var docRoot = document.documentElement;
    if (docRoot) {
      docRoot.dataset.theme = savedTheme;
      docRoot.classList.toggle('dark', savedTheme === 'dark');
      docRoot.style.colorScheme = savedTheme;
    }
  } catch (_) {}

  var ua = String((navigator && navigator.userAgent) || '');
  if (ua.indexOf('LearnixAndroid') !== -1 || window.Capacitor) return;

  var origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  var rawConsoleDebug = window.console && typeof window.console.debug === 'function' ? window.console.debug : null;
  var origConsoleDebug = rawConsoleDebug ? rawConsoleDebug.bind(window.console) : null;
  var fnToString = Function.prototype.toString;
  var hasOwn = Object.prototype.hasOwnProperty;
  var lockedReason = null;
  var lockOverlay = null;
  var guardSentinel = null;
  var guardStyleEl = null;
  var dynamicGuardEl = null;
  var dynamicGuardStyleEl = null;
  var dynamicGuardClass = 'lx_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  var timerCanaryScheduled = false;
  var shortCircuitTimerScheduled = false;
  var blobCanaryScheduled = false;
  var dnrProbeScheduled = false;
  var nativeHasOwnStack = false;
  var nativeStackIsDataProp = false;
  var lastRightDownAt = 0;

  try {
    (null).x;
  } catch (baseErr) {
    try {
      void baseErr.stack;
      var baseStackDesc = Object.getOwnPropertyDescriptor(baseErr, 'stack');
      nativeHasOwnStack = Boolean(baseStackDesc);
      nativeStackIsDataProp = Boolean(baseStackDesc && 'value' in baseStackDesc);
    } catch (_) {}
  }

  function isMobileEnv() {
    return (
      /Android|iPhone|iPad|iPod|Mobile|LearnixAndroid/i.test(ua) ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
    );
  }

  function hasExtensionStackFrame(err) {
    try {
      var stack = String((err && err.stack) || '');
      if (
        stack.indexOf('chrome-extension://') !== -1 ||
        stack.indexOf('moz-extension://') !== -1 ||
        stack.indexOf('safari-web-extension://') !== -1 ||
        stack.indexOf('edge-extension://') !== -1
      ) {
        return true;
      }
      if (err && typeof err === 'object') {
        var desc = Object.getOwnPropertyDescriptor(err, 'stack');
        if (desc) {
          if (!nativeHasOwnStack) return true;
          if (!nativeStackIsDataProp && 'value' in desc) return true;
          if (typeof desc.get === 'function' && fnToString.call(desc.get).indexOf('[native code]') === -1) {
            return true;
          }
        }
      }
      return false;
    } catch (_) {
      return false;
    }
  }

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
      return fnToString.call(fn).indexOf('[native code]') !== -1;
    } catch (_) {
      return false;
    }
  }

  function isToStringTampered() {
    try {
      var ts = Function.prototype.toString;
      if (!isGenuineNativeMethod(ts, 'toString')) return true;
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
        if (toStringFrames && toStringFrames.length >= 2) return true;
      }
      if (!threw) return true;
    } catch (_) {
      return true;
    }
    return false;
  }

  function isNativeCallableProxied(callableFn) {
    if (typeof callableFn !== 'function' || typeof Error !== 'function') return false;
    var prevPrepare = Error.prepareStackTrace;
    var capturedFrames = null;
    try {
      Error.prepareStackTrace = function (_err, structuredStack) {
        capturedFrames = structuredStack;
        return '';
      };
      function _lxNativeCallProbe() {
        callableFn.call({});
      }
      try {
        _lxNativeCallProbe();
      } catch (e) {
        void e.stack;
      }
      if (Array.isArray(capturedFrames) && capturedFrames.length > 0) {
        var probeIdx = -1;
        for (var fi = 0; fi < capturedFrames.length; fi++) {
          var fnName = '';
          try {
            fnName = String(capturedFrames[fi].getFunctionName() || '');
          } catch (_) {}
          if (fnName === '_lxNativeCallProbe') {
            probeIdx = fi;
            break;
          }
        }
        if (probeIdx > 1) return true;
        if (probeIdx === 1) {
          var topFile = null;
          var topLine = null;
          try {
            topFile = capturedFrames[0].getFileName();
            topLine = capturedFrames[0].getLineNumber();
          } catch (_) {}
          if (topFile || topLine != null) return true;
        }
      }
    } catch (_) {
    } finally {
      try {
        if (prevPrepare === undefined) {
          delete Error.prepareStackTrace;
        } else {
          Error.prepareStackTrace = prevPrepare;
        }
      } catch (_) {}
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
        if (
          !verdict &&
          !isMobileEnv() &&
          cleanWin &&
          typeof cleanWin.outerWidth === 'number' &&
          typeof cleanWin.outerHeight === 'number' &&
          cleanWin.outerWidth > 0 &&
          cleanWin.outerHeight > 0 &&
          window.outerWidth > 0 &&
          window.outerHeight > 0 &&
          (Math.abs(cleanWin.outerWidth - window.outerWidth) > 4 ||
            Math.abs(cleanWin.outerHeight - window.outerHeight) > 4)
        ) {
          verdict = 'Cross-realm viewport-spoofing inspect extension detected';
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

    if (rootNode && (!dynamicGuardStyleEl || !dynamicGuardStyleEl.isConnected)) {
      var dst = document.createElement('style');
      dst.setAttribute('data-lx-guard-style', '2');
      dst.textContent =
        '.' +
        dynamicGuardClass +
        '{-webkit-user-select:none;user-select:none;position:fixed;right:0;bottom:0;width:4px;height:4px;overflow:hidden;opacity:0.01;pointer-events:none;}';
      dynamicGuardStyleEl = dst;
      rootNode.appendChild(dst);
    }
    if (bodyOrRoot && (!dynamicGuardEl || !dynamicGuardEl.isConnected)) {
      var del = document.createElement('span');
      del.className = dynamicGuardClass;
      del.textContent = 'x';
      dynamicGuardEl = del;
      bodyOrRoot.appendChild(del);
    }
  }

  function hasInjectedUserSelectStyles() {
    try {
      if (document.querySelector('[data-ce-sel]')) {
        return 'Attribute-based user-select unlocker extension detected';
      }
      if ('adoptedStyleSheets' in document && Array.isArray(document.adoptedStyleSheets)) {
        for (var a = 0; a < document.adoptedStyleSheets.length; a++) {
          var sheet = document.adoptedStyleSheets[a];
          if (!sheet) continue;
          try {
            var rules = sheet.cssRules || [];
            for (var r = 0; r < rules.length; r++) {
              var ruleTxt = String(rules[r].cssText || '').replace(/\s+/g, '').toLowerCase();
              if (
                ruleTxt.indexOf('user-select:text!important') !== -1 ||
                ruleTxt.indexOf('-webkit-user-select:text!important') !== -1
              ) {
                return 'Adopted-stylesheet user-select unlocker extension detected';
              }
            }
          } catch (_) {}
        }
      }

      var styles = document.querySelectorAll('style');
      for (var s = 0; s < styles.length; s++) {
        var stEl = styles[s];
        if (stEl === guardStyleEl || stEl === dynamicGuardStyleEl || stEl.hasAttribute('data-lx-guard-style')) continue;
        var txt = String(stEl.textContent || '').replace(/\s+/g, '').toLowerCase();
        if (
          txt.indexOf('user-select:text!important') !== -1 ||
          txt.indexOf('-webkit-user-select:text!important') !== -1
        ) {
          return 'Injected style user-select unlocker extension detected';
        }
      }

      var rootEl = document.getElementById('root');
      if (rootEl && window.getComputedStyle) {
        if (rootEl.hasAttribute('data-ce-sel')) {
          return 'Root user-select attribute unlocker extension detected';
        }
        var rcs = window.getComputedStyle(rootEl);
        var rus = String((rcs && (rcs.userSelect || rcs.webkitUserSelect)) || '').toLowerCase();
        if (rus === 'text' || rus === 'all') {
          return 'Computed root user-select unlocker extension detected';
        }
      }
    } catch (_) {}
    return null;
  }

  function detectDevToolsConsoleProbe() {
    if (isMobileEnv() || !origConsoleDebug || !rawConsoleDebug) return null;
    try {
      if (!isGenuineNativeMethod(rawConsoleDebug, 'debug') || isNativeCallableProxied(rawConsoleDebug)) {
        return null;
      }
      var opened = false;
      var probeEl = document.createElement('div');
      Object.defineProperty(probeEl, 'id', {
        get: function () {
          opened = true;
          return '';
        },
        configurable: true,
      });
      origConsoleDebug(probeEl);
      if (opened) {
        return 'Developer tools inspector detected';
      }
    } catch (_) {}
    return null;
  }

  function detectBypassExtension() {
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

    if (isToStringTampered()) {
      return 'Stealth prototype-masking extension detected';
    }

    try {
      if (window.eval && !isGenuineNativeMethod(window.eval, 'eval')) {
        return 'Script eval-hook extension detected';
      }
      if (
        (window.setTimeout && (!isGenuineNativeMethod(window.setTimeout, 'setTimeout') || isNativeCallableProxied(window.setTimeout))) ||
        (window.setInterval && (!isGenuineNativeMethod(window.setInterval, 'setInterval') || isNativeCallableProxied(window.setInterval)))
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
        if (cwDesc && cwDesc.get) {
          if (!isGenuineNativeMethod(cwDesc.get, ['get contentWindow', 'contentWindow', '']) || isNativeCallableProxied(cwDesc.get)) {
            return 'Iframe hook bypass extension detected';
          }
        }
      }
      if (window.URL && typeof window.URL.createObjectURL === 'function') {
        if (!isGenuineNativeMethod(window.URL.createObjectURL, 'createObjectURL') || isNativeCallableProxied(window.URL.createObjectURL)) {
          return 'URL object hook bypass extension detected';
        }
      }
    } catch (_) {}

    try {
      var fnProbe = new window.Function('return function(){debugger;};');
      if (fnToString.call(fnProbe).indexOf('debugger') === -1) {
        return 'Function-rewriting bypass extension detected';
      }
    } catch (_) {}
    try {
      var evalProbe = window.eval('(function(){debugger;})');
      if (typeof evalProbe === 'function' && fnToString.call(evalProbe).indexOf('debugger') === -1) {
        return 'Eval-rewriting bypass extension detected';
      }
    } catch (_) {}

    try {
      var ow = Object.getOwnPropertyDescriptor(window, 'outerWidth');
      var oh = Object.getOwnPropertyDescriptor(window, 'outerHeight');
      if (
        (ow && ow.get && (!isGenuineNativeMethod(ow.get, ['get outerWidth', 'outerWidth', '']) || isNativeCallableProxied(ow.get))) ||
        (oh && oh.get && (!isGenuineNativeMethod(oh.get, ['get outerHeight', 'outerHeight', '']) || isNativeCallableProxied(oh.get)))
      ) {
        return 'Viewport-spoofing inspect extension detected';
      }
    } catch (_) {}

    var cssHit = hasInjectedUserSelectStyles();
    if (cssHit) return cssHit;

    try {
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
      if (dynamicGuardEl && dynamicGuardEl.isConnected && dynamicGuardStyleEl && dynamicGuardStyleEl.isConnected) {
        var dcs = window.getComputedStyle(dynamicGuardEl);
        var dus = String((dcs && (dcs.userSelect || dcs.webkitUserSelect)) || '').toLowerCase();
        if (dus === 'text' || dus === 'all') {
          return 'CSS user-select unlocker extension detected';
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

  // DNR Honeypot: detects extensions using declarativeNetRequest to block `shield-boot` script loads
  function runDnrScriptBlockCanary() {
    if (dnrProbeScheduled || lockedReason || !origFetch) return;
    dnrProbeScheduled = true;
    try {
      var parent = document.head || document.documentElement;
      if (!parent) return;
      var s = document.createElement('script');
      s.async = true;
      s.src = '/shield-boot.js?v=1.0.36&p=' + Date.now().toString(36);
      s.onerror = function () {
        if (lockedReason) return;
        origFetch('/api/health', { method: 'GET', cache: 'no-store' })
          .then(function (res) {
            if (!lockedReason && res && res.ok) {
              triggerGlobalLockdown('Client script-blocking bypass extension detected');
            }
          })
          .catch(function () {});
      };
      parent.appendChild(s);
    } catch (_) {}
  }

  // Short-circuit dead-code timer canary: never hits `debugger` even if DevTools is open,
  // but catches `isDebuggerTrapFn` timer wrappers that replace functions containing `debugger;` with noop.
  function runShortCircuitTimerCanary() {
    if (shortCircuitTimerScheduled || lockedReason) return;
    if (document.visibilityState === 'hidden') return;
    shortCircuitTimerScheduled = true;
    try {
      var ran = false;
      window.setTimeout(function () {
        ran = true;
        return;
        debugger;
      }, 0);
      window.setTimeout(function () {
        if (!lockedReason && document.visibilityState !== 'hidden' && !ran) {
          triggerGlobalLockdown('Timer callback-swallowing bypass extension detected');
        }
      }, 250);
    } catch (_) {}
  }

  function runAsyncTimerCanary() {
    if (timerCanaryScheduled || lockedReason) return;
    if (document.visibilityState === 'hidden') return;
    timerCanaryScheduled = true;
    try {
      var callbackExecuted = false;
      window.setTimeout(function () {
        callbackExecuted = true;
        if (Math.random() < -1) {
          debugger;
        }
      }, 0);
      window.setTimeout(function () {
        if (!lockedReason && document.visibilityState !== 'hidden' && !callbackExecuted) {
          triggerGlobalLockdown('Timer callback-swallowing bypass extension detected');
        }
      }, 260);
    } catch (_) {}
  }

  function runAsyncBlobContentCanary() {
    if (blobCanaryScheduled || lockedReason || typeof window.Blob !== 'function') return;
    blobCanaryScheduled = true;
    try {
      var sample = 'function _p(){debugger;}';
      var b = new window.Blob([sample], { type: 'text/javascript' });
      if (typeof b.text === 'function') {
        b.text()
          .then(function (txt) {
            if (!lockedReason && txt !== sample) {
              triggerGlobalLockdown('Blob content-rewriting bypass extension detected');
            }
          })
          .catch(function () {});
      }
    } catch (_) {}
  }

  ensureSentinel();
  var immediateHit = detectBypassExtension() || checkCrossRealmIntegrity() || detectDevToolsConsoleProbe();
  if (immediateHit) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        triggerGlobalLockdown(immediateHit);
      });
    }
    triggerGlobalLockdown(immediateHit);
  } else {
    runDnrScriptBlockCanary();
    runShortCircuitTimerCanary();
    runAsyncTimerCanary();
    runAsyncBlobContentCanary();
  }

  function recordRightPress(e) {
    if (e && e.isTrusted && e.button === 2) {
      lastRightDownAt = Date.now();
    }
  }
  window.addEventListener('pointerdown', recordRightPress, true);
  window.addEventListener('mousedown', recordRightPress, true);

  // Catches ISOLATED-world extensions that swallow trusted right-click pointerdown/mousedown/contextmenu
  // via stopImmediatePropagation() while forgetting `auxclick` (button === 2).
  window.addEventListener(
    'auxclick',
    function (e) {
      if (e && e.isTrusted && e.button === 2 && !lockedReason) {
        if (Date.now() - lastRightDownAt > 1800) {
          triggerGlobalLockdown('Trusted right-click interception extension detected');
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true
  );

  // Post-interaction optical check: catches ISOLATED-world on-demand `unlockElementSelection`
  function schedulePostInteractionCheck() {
    if (lockedReason) return;
    window.setTimeout(function () {
      if (lockedReason) return;
      var hit = hasInjectedUserSelectStyles();
      if (hit) triggerGlobalLockdown(hit);
    }, 0);
  }
  window.addEventListener('pointerdown', schedulePostInteractionCheck, true);
  window.addEventListener('mousedown', schedulePostInteractionCheck, true);
  window.addEventListener('touchstart', schedulePostInteractionCheck, true);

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

  window.addEventListener(
    'keydown',
    function (e) {
      schedulePostInteractionCheck();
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
      var mo = new MutationObserver(function (mutations) {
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
            return;
          }
        }
        if (Array.isArray(mutations)) {
          for (var m = 0; m < mutations.length; m++) {
            var mut = mutations[m];
            if (mut.type === 'attributes') {
              if (mut.attributeName === 'data-ce-sel') {
                triggerGlobalLockdown('Attribute user-select unlocker extension detected');
                return;
              }
              if (mut.attributeName === 'style') {
                var tgt = mut.target;
                if (
                  tgt &&
                  tgt.nodeType === 1 &&
                  tgt.style &&
                  !tgt.hasAttribute('data-lx-lockdown') &&
                  !tgt.hasAttribute('data-lx-allow-select') &&
                  !tgt.hasAttribute('data-lx-selectable') &&
                  !isEditableTarget(tgt) &&
                  (tgt.style.getPropertyValue('user-select') === 'text' ||
                    tgt.style.getPropertyValue('user-select') === 'all' ||
                    tgt.style.getPropertyValue('-webkit-user-select') === 'text' ||
                    tgt.style.getPropertyValue('-webkit-user-select') === 'all')
                ) {
                  triggerGlobalLockdown('Inline user-select unlocker extension detected');
                  return;
                }
              }
            } else if (mut.type === 'childList' && mut.addedNodes && mut.addedNodes.length > 0) {
              for (var n = 0; n < mut.addedNodes.length; n++) {
                var node = mut.addedNodes[n];
                if (node && node.nodeType === 1 && String(node.tagName || '').toUpperCase() === 'STYLE') {
                  var styleCheck = hasInjectedUserSelectStyles();
                  if (styleCheck) {
                    triggerGlobalLockdown(styleCheck);
                    return;
                  }
                }
              }
            }
          }
        }
      });
      mo.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
      });
    }
  });

  window.addEventListener('resize', function () {
    if (lockedReason) return;
    var hit = detectBypassExtension() || checkCrossRealmIntegrity();
    if (hit) triggerGlobalLockdown(hit);
  });

  window.setInterval(function () {
    if (lockedReason) {
      renderLockdownOverlay();
      return;
    }
    ensureSentinel();
    var hit = detectBypassExtension() || detectDevToolsConsoleProbe();
    if (hit) triggerGlobalLockdown(hit);
  }, 800);
})();
