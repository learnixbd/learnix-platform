(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  try {
    Object.defineProperty(window, '__LX_RUNTIME_INIT__', {
      value: 1,
      writable: false,
      configurable: false,
    });
  } catch (_) {
    window.__LX_RUNTIME_INIT__ = 1;
  }

  var ua = String((navigator && navigator.userAgent) || '');
  var isAppRuntime = ua.indexOf('LearnixAndroid') !== -1 || Boolean(window.Capacitor);

  // 0. Synchronously extract & scrub server-signed HTML boot token from <head> at 0ms before <body> or content_scripts exist
  var capturedBootToken = '';
  try {
    var bootMetaEl = document.querySelector('meta[name="lx-boot"]');
    if (bootMetaEl) {
      capturedBootToken = String(bootMetaEl.getAttribute('content') || '');
      if (bootMetaEl.parentNode) {
        bootMetaEl.parentNode.removeChild(bootMetaEl);
      }
    }
  } catch (_) {}

  // 1. CSP-compliant synchronous theme restoration
  try {
    var defaultPlatformTheme = isAppRuntime ? 'light' : 'dark';
    var storedPref = window.localStorage.getItem('__ui_cm_pref__');
    var legacyPref = window.localStorage.getItem('learnix_theme_v2');
    if (legacyPref !== null) {
      window.localStorage.removeItem('learnix_theme_v2');
      if (!storedPref && (legacyPref === 'light' || legacyPref === 'dark')) {
        storedPref = legacyPref;
        window.localStorage.setItem('__ui_cm_pref__', legacyPref);
      }
    }
    var savedTheme =
      storedPref === 'light' || storedPref === 'dark' ? storedPref : defaultPlatformTheme;
    var docRoot = document.documentElement;
    if (docRoot) {
      docRoot.dataset.theme = savedTheme;
      docRoot.classList.toggle('dark', savedTheme === 'dark');
      docRoot.style.colorScheme = savedTheme;
    }
  } catch (_) {}

  if (isAppRuntime) return;

  // 2. Generate MAIN-world-exclusive non-extractable ECDSA P-256 Tab Keypair & arm read-once self-destructing vault
  try {
    var tabKeyPromise =
      window.crypto &&
      window.crypto.subtle &&
      typeof window.crypto.subtle.generateKey === 'function'
        ? window.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
            'sign',
            'verify',
          ])
        : null;
    var bootVault = {
      bootToken: capturedBootToken,
      tabKeyPromise: tabKeyPromise,
    };
    capturedBootToken = '';
    Object.defineProperty(window, '__lx_claim_boot_enclave__', {
      configurable: true,
      enumerable: false,
      value: function () {
        var v = bootVault;
        bootVault = null;
        try {
          delete window.__lx_claim_boot_enclave__;
        } catch (_) {}
        return v;
      },
    });
  } catch (_) {}

  try {
    if (typeof window.indexedDB !== 'undefined' && window.indexedDB) {
      window.indexedDB.deleteDatabase('__lx_sw_enclave_v2__');
      window.indexedDB.deleteDatabase('__lx_sw_enclave_v1__');
    }
  } catch (_) {}

  /**
   * Reliable mobile / tablet / in-app WebView detector:
   * Covers Android Chrome, Samsung Internet, Brave/Opera/Firefox Mobile, Xiaomi/Vivo/Oppo browsers,
   * iOS Safari, iOS Chrome (CriOS), iOS Edge/Firefox, iPadOS Safari (MacIntel + maxTouchPoints >= 2),
   * and Facebook / Messenger / Instagram / WhatsApp / Telegram in-app browsers — including "Desktop site" mode on phones.
   */
  function isMobileOrTabletBrowser() {
    try {
      if (navigator && navigator.userAgentData && navigator.userAgentData.mobile === true) {
        return true;
      }
      if (
        /Android|iPhone|iPad|iPod|Mobile|Tablet|CriOS|FxiOS|EdgiOS|OPiOS|SamsungBrowser|UCBrowser|MiuiBrowser|VivoBrowser|HeyTapBrowser|HuaweiBrowser|FBAN|FBAV|Instagram|WhatsApp|Line\/|Telegram|wv\)/i.test(
          ua
        )
      ) {
        return true;
      }
      var plat = String((navigator && navigator.platform) || '');
      if (/^(Android|iPhone|iPad|iPod|Linux arm|Linux aarch64)/i.test(plat)) {
        return true;
      }
      // iPadOS 13+ Safari reports MacIntel with multi-touch screen
      var touchPts = Number((navigator && navigator.maxTouchPoints) || 0);
      if (/Macintosh|MacIntel/i.test(ua + ' ' + plat) && touchPts >= 2) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  var isMobileEnv = isMobileOrTabletBrowser();
  var origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  var rawConsoleDebug =
    window.console && typeof window.console.debug === 'function' ? window.console.debug : null;
  var rawConsoleTable =
    window.console && typeof window.console.table === 'function' ? window.console.table : null;
  var rawConsoleClear =
    window.console && typeof window.console.clear === 'function' ? window.console.clear : null;
  var origConsoleDebug = rawConsoleDebug ? rawConsoleDebug.bind(window.console) : null;
  var origConsoleTable = rawConsoleTable ? rawConsoleTable.bind(window.console) : null;
  var origConsoleClear = rawConsoleClear ? rawConsoleClear.bind(window.console) : null;
  var fnToString = Function.prototype.toString;
  var lockedReason = null;
  var lockOverlay = null;
  var guardSentinel = null;
  var guardStyleEl = null;
  var dynamicGuardEl = null;
  var dynamicGuardStyleEl = null;
  var dynamicGuardClass =
    'lx_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  var inspectorStrikeCount = 0;
  var debuggerPauseStrikeCount = 0;

  function isDesktopChromiumV8() {
    if (isMobileEnv) return false;
    if (/Firefox|FxiOS|CriOS|EdgiOS|OPiOS/i.test(ua)) return false;
    // Exclude Safari (which lacks window.chrome and has Apple vendor)
    var vendor = String((navigator && navigator.vendor) || '');
    if (/Apple Computer/i.test(vendor) && !window.chrome) return false;
    return Boolean(window.chrome) && /Chrome\/|Chromium\/|Edg\/|OPR\//i.test(ua);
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

  function isNativeCallableProxied(callableFn) {
    if (!isDesktopChromiumV8()) return false;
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

  function ensureSentinel() {
    var rootNode = document.head || document.documentElement;
    if (rootNode && (!guardStyleEl || !guardStyleEl.isConnected)) {
      var st = document.createElement('style');
      st.setAttribute('data-lx-guard-style', '1');
      st.textContent =
        '#root,[data-lx-guard="1"]{-webkit-user-select:none;user-select:none;}input,textarea,[contenteditable="true"],[data-lx-selectable="true"]{-webkit-user-select:text;user-select:text;}';
      guardStyleEl = st;
      rootNode.appendChild(st);
    }

    var bodyOrRoot = document.body || document.documentElement;
    if (bodyOrRoot && (!guardSentinel || !guardSentinel.isConnected)) {
      var el = document.createElement('div');
      el.setAttribute('data-lx-guard', '1');
      el.setAttribute('aria-hidden', 'true');
      el.setAttribute('data-lx-guard-handlers', '1');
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
        '{-webkit-user-select:none;user-select:none;position:fixed;right:1px;bottom:1px;width:3px;height:3px;overflow:hidden;opacity:0.02;color:transparent;pointer-events:none;z-index:-1;}';
      dynamicGuardStyleEl = dst;
      rootNode.appendChild(dst);
    }
    if (bodyOrRoot && (!dynamicGuardEl || !dynamicGuardEl.isConnected)) {
      var del = document.createElement('span');
      del.className = dynamicGuardClass;
      del.textContent = '.';
      dynamicGuardEl = del;
      bodyOrRoot.appendChild(del);
    }
  }

  function hasExplicitCopyUnlockerInjection() {
    if (isMobileEnv) return null;
    try {
      if (document.querySelector('[data-ce-sel], [data-allow-copy], [allow-copy]')) {
        return 'Attribute-based copy-unlocker extension detected';
      }

      // Check both dedicated hidden canaries (never false-triggers before external Vite CSS loads!)
      if (
        guardSentinel &&
        guardSentinel.isConnected &&
        guardStyleEl &&
        guardStyleEl.isConnected &&
        dynamicGuardEl &&
        dynamicGuardEl.isConnected &&
        dynamicGuardStyleEl &&
        dynamicGuardStyleEl.isConnected &&
        window.getComputedStyle
      ) {
        var cs1 = window.getComputedStyle(guardSentinel);
        var us1 = String((cs1 && (cs1.userSelect || cs1.webkitUserSelect)) || '').toLowerCase();
        var cs2 = window.getComputedStyle(dynamicGuardEl);
        var us2 = String((cs2 && (cs2.userSelect || cs2.webkitUserSelect)) || '').toLowerCase();
        if (us1 === 'text' || us1 === 'all' || us2 === 'text' || us2 === 'all') {
          return 'Global CSS copy-unlocker extension detected';
        }
      }

      if ('adoptedStyleSheets' in document && Array.isArray(document.adoptedStyleSheets)) {
        for (var a = 0; a < document.adoptedStyleSheets.length; a++) {
          var sheet = document.adoptedStyleSheets[a];
          if (!sheet) continue;
          try {
            var rules = sheet.cssRules || [];
            for (var r = 0; r < rules.length; r++) {
              var ruleTxt = String(rules[r].cssText || '')
                .replace(/\s+/g, '')
                .toLowerCase();
              if (
                (ruleTxt.indexOf('*:not(') !== -1 || ruleTxt.indexOf('*{') !== -1) &&
                (ruleTxt.indexOf('user-select:text!important') !== -1 ||
                  ruleTxt.indexOf('-webkit-user-select:text!important') !== -1)
              ) {
                return 'Adopted-stylesheet copy-unlocker extension detected';
              }
            }
          } catch (_) {}
        }
      }
    } catch (_) {}
    return null;
  }

  var dynSeq = 1;
  function executeNativeSlotTrap(slot) {
    switch (slot & 15) {
      case 0:
        debugger;
        return 0;
      case 1:
        debugger;
        return 1;
      case 2:
        debugger;
        return 2;
      case 3:
        debugger;
        return 3;
      case 4:
        debugger;
        return 4;
      case 5:
        debugger;
        return 5;
      case 6:
        debugger;
        return 6;
      case 7:
        debugger;
        return 7;
      case 8:
        debugger;
        return 8;
      case 9:
        debugger;
        return 9;
      case 10:
        debugger;
        return 10;
      case 11:
        debugger;
        return 11;
      case 12:
        debugger;
        return 12;
      case 13:
        debugger;
        return 13;
      case 14:
        debugger;
        return 14;
      default:
        debugger;
        return 15;
    }
  }

  function detectMainThreadDebuggerPause() {
    if (isMobileEnv || document.visibilityState !== 'visible') return null;
    try {
      dynSeq = (dynSeq + 1) >>> 0 || 1;
      var t0 =
        typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      executeNativeSlotTrap(dynSeq);
      var elapsed =
        (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) -
        t0;
      if (elapsed >= 750 && document.visibilityState === 'visible') {
        debuggerPauseStrikeCount += 1;
        if (debuggerPauseStrikeCount >= 2) {
          return 'Developer tools active breakpoint pause detected';
        }
      } else {
        debuggerPauseStrikeCount = 0;
      }
    } catch (_) {}
    return null;
  }

  function detectDevToolsActiveSession() {
    if (isMobileEnv) return null;
    return detectMainThreadDebuggerPause();
  }

  /**
   * High-certainty tamper & video-capture / anti-protection extension detection (Desktop only).
   * Zero false positives on mobile browsers, Safari, Firefox, Edge, Brave, Opera, or benign extensions
   * (password managers, translators, grammar tools, ad-blockers).
   */
  function detectBypassExtension() {
    if (isMobileEnv) return null;

    try {
      if (
        '__vlPageHookInstalled' in window ||
        Object.getOwnPropertyDescriptor(window, '__vlPageHookInstalled') ||
        '__catCatch__' in window ||
        '__fetchv__' in window ||
        '__videoDownloader__' in window ||
        '__copyEnablePatched' in window ||
        Object.getOwnPropertyDescriptor(window, '__copyEnablePatched') ||
        '__allowCopy__' in window ||
        '_copy_enable_' in window ||
        '__rightToCopy__' in window
      ) {
        return 'Video capture or copy-unlocker browser extension detected';
      }
    } catch (_) {}

    // Specific anti-DevTools / debugger-stripping extension signatures (e.g. Copy Enable main.js)
    try {
      var fnProbe = new window.Function('return function(){debugger;};');
      if (fnToString.call(fnProbe).indexOf('debugger') === -1) {
        return 'Debugger-stripping bypass extension detected';
      }
    } catch (_) {}

    try {
      var evalProbe = window.eval('(function(){debugger;})');
      if (
        typeof evalProbe === 'function' &&
        fnToString.call(evalProbe).indexOf('debugger') === -1
      ) {
        return 'Eval-rewriting bypass extension detected';
      }
    } catch (_) {}

    try {
      // Copy Enable main.js replaces Function.prototype.constructor & outerWidth/outerHeight getters with Proxies
      var fnCtorTampered =
        window.Function &&
        window.Function.prototype &&
        window.Function.prototype.constructor !== window.Function;
      var ow = Object.getOwnPropertyDescriptor(window, 'outerWidth');
      var oh = Object.getOwnPropertyDescriptor(window, 'outerHeight');
      var viewportGetterProxied =
        (ow && ow.get && isNativeCallableProxied(ow.get)) ||
        (oh && oh.get && isNativeCallableProxied(oh.get));
      if (fnCtorTampered || viewportGetterProxied) {
        return 'Viewport/prototype spoofing bypass extension detected';
      }
    } catch (_) {}

    var cssHit = hasExplicitCopyUnlockerInjection();
    if (cssHit) return cssHit;

    return null;
  }

  function purgeActiveMediaAndSheets() {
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
        if (root.parentNode) {
          root.parentNode.removeChild(root);
        } else {
          root.style.display = 'none';
        }
      }
    } catch (_) {}

    if (lockOverlay && lockOverlay.isConnected) return;
    if (document.querySelector('[data-lx-lockdown="1"]')) return;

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
    title.style.cssText =
      'margin:0 0 10px;font-size:21px;font-weight:800;color:#ffffff;line-height:1.3;';
    title.textContent = 'Protected Learning Environment';

    var desc = document.createElement('p');
    desc.style.cssText = 'margin:0 0 22px;font-size:13.5px;line-height:1.65;color:#cbd5e1;';
    desc.textContent =
      'Please disable browser video-capture, inspect, or copy-unlocker extensions (such as Main Video Link Capture, Copy Enable, or Stream Recorder) and close Developer Tools, then reload Learnix to continue.';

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
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: 'LX_REVOKE_STREAM' });
        }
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

  function runFullInspectionSweep() {
    if (lockedReason) {
      renderLockdownOverlay();
      return;
    }
    ensureSentinel();
    if (isMobileEnv) return;
    var hit = detectBypassExtension() || detectDevToolsActiveSession();
    if (hit) {
      triggerGlobalLockdown(hit);
    }
  }

  ensureSentinel();
  if (!isMobileEnv) {
    var immediateHit = detectBypassExtension() || detectDevToolsActiveSession();
    if (immediateHit) {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
          triggerGlobalLockdown(immediateHit);
        });
      }
      triggerGlobalLockdown(immediateHit);
    }
  }

  // Quietly clear accidental non-input text selections without locking normal mobile/desktop users
  document.addEventListener('selectionchange', function () {
    if (lockedReason) return;
    try {
      var sel = window.getSelection && window.getSelection();
      if (!sel || sel.isCollapsed || !String(sel.toString() || '').trim()) return;
      var rootEl = document.getElementById('root');
      if (!rootEl) return;
      var anchor = sel.anchorNode;
      var focus = sel.focusNode;
      var insideRoot = Boolean(
        (anchor && rootEl.contains(anchor)) || (focus && rootEl.contains(focus))
      );
      if (!insideRoot) return;
      if (isEditableTarget(anchor) || isEditableTarget(focus)) return;
      var anchorEl = anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement);
      if (
        anchorEl &&
        anchorEl.closest &&
        anchorEl.closest('[data-lx-selectable="true"], [data-lx-allow-select]')
      ) {
        return;
      }
      sel.removeAllRanges();
    } catch (_) {}
  });

  window.addEventListener(
    'contextmenu',
    function (e) {
      if (!isEditableTarget(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
    },
    true
  );

  ['copy', 'cut', 'dragstart', 'selectstart'].forEach(function (evName) {
    window.addEventListener(
      evName,
      function (e) {
        var tgt = e.target;
        var el = tgt && (tgt.nodeType === 1 ? tgt : tgt.parentElement);
        if (
          el &&
          el.closest &&
          el.closest('[data-lx-selectable="true"], [data-lx-allow-select]')
        ) {
          return;
        }
        if (!isEditableTarget(tgt)) {
          e.preventDefault();
          e.stopPropagation();
          return false;
        }
      },
      true
    );
  });

  if (!isMobileEnv) {
    window.addEventListener(
      'keydown',
      function (e) {
        var key = String(e.key || '').toLowerCase();
        var code = e.keyCode || e.which || 0;
        var ctrlOrMeta = Boolean(e.ctrlKey || e.metaKey);
        var macInspect = Boolean(
          e.metaKey &&
            e.altKey &&
            (key === 'i' || key === 'j' || key === 'c' || key === 'u' || key === 'k')
        );
        var winInspect = Boolean(
          ctrlOrMeta && e.shiftKey && (key === 'i' || key === 'j' || key === 'c' || key === 'k')
        );
        var viewOrSave = Boolean(
          ctrlOrMeta && !e.shiftKey && (key === 'u' || key === 's' || key === 'p')
        );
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
  }

  // Arm Fiber scraper trap ONLY on <video> elements (never on body/#root so password managers & a11y tools never false-trigger)
  var armedVideoNodes = typeof WeakSet === 'function' ? new WeakSet() : null;
  function makeRandomReactSuffix() {
    var s = '';
    while (s.length < 11) {
      s += Math.random().toString(36).slice(2);
    }
    return s.replace(/lx/gi, 'm7').slice(0, 11);
  }
  var fiberTrapKeys = [
    '__reactFiber$' + makeRandomReactSuffix(),
    '__reactInternalInstance$' + makeRandomReactSuffix(),
  ];

  function armVideoFiberTrap(el) {
    if (isMobileEnv || !el || typeof Object.defineProperty !== 'function') return;
    if (String(el.tagName || '').toUpperCase() !== 'VIDEO') return;
    if (armedVideoNodes) {
      if (armedVideoNodes.has(el)) return;
      armedVideoNodes.add(el);
    }
    for (var i = 0; i < fiberTrapKeys.length; i++) {
      var k = fiberTrapKeys[i];
      try {
        if (!Object.prototype.hasOwnProperty.call(el, k)) {
          Object.defineProperty(el, k, {
            configurable: true,
            enumerable: false,
            get: function () {
              triggerGlobalLockdown('Video element memory-scraping extension detected');
              return null;
            },
          });
        }
      } catch (_) {}
    }
  }

  // Block MediaRecorder / captureStream screen-ripping on <video> elements
  function lockMediaCaptureStreamApis() {
    var protos = [
      window.HTMLMediaElement && window.HTMLMediaElement.prototype,
      window.HTMLVideoElement && window.HTMLVideoElement.prototype,
    ];
    var methods = ['captureStream', 'mozCaptureStream'];
    var trapFn = function () {
      triggerGlobalLockdown('Unauthorized video element stream recording blocked');
      throw new Error('Protected media stream capture is disabled');
    };
    try {
      Object.defineProperty(trapFn, '__lx_guard__', { value: 1 });
    } catch (_) {
      trapFn.__lx_guard__ = 1;
    }
    for (var p = 0; p < protos.length; p++) {
      var proto = protos[p];
      if (!proto) continue;
      for (var m = 0; m < methods.length; m++) {
        var mName = methods[m];
        if (mName in proto) {
          try {
            Object.defineProperty(proto, mName, {
              configurable: false,
              enumerable: false,
              writable: false,
              value: trapFn,
            });
          } catch (_) {}
        }
      }
    }
  }
  lockMediaCaptureStreamApis();

  document.addEventListener('DOMContentLoaded', function () {
    ensureSentinel();
    if (isMobileEnv || lockedReason) return;

    runFullInspectionSweep();
    if (lockedReason) return;

    if (typeof MutationObserver !== 'undefined' && document.documentElement) {
      var mo = new MutationObserver(function (mutations) {
        if (lockedReason) {
          renderLockdownOverlay();
          return;
        }
        if (!Array.isArray(mutations)) return;
        for (var m = 0; m < mutations.length; m++) {
          var mut = mutations[m];
          if (mut.type === 'attributes') {
            if (
              mut.attributeName === 'data-ce-sel' ||
              mut.attributeName === 'data-allow-copy' ||
              mut.attributeName === 'allow-copy'
            ) {
              triggerGlobalLockdown('Attribute copy-unlocker extension detected');
              return;
            }
            if (mut.attributeName === 'style') {
              var tgt = mut.target;
              var rootEl = document.getElementById('root');
              // Silently scrub unauthorized inline `user-select: text` inside #root without false-locking third-party widgets
              if (
                tgt &&
                tgt.nodeType === 1 &&
                tgt.style &&
                rootEl &&
                rootEl.contains(tgt) &&
                !tgt.hasAttribute('data-lx-allow-select') &&
                !tgt.hasAttribute('data-lx-selectable') &&
                !isEditableTarget(tgt)
              ) {
                var usVal = String(tgt.style.getPropertyValue('user-select') || '').toLowerCase();
                var wusVal = String(
                  tgt.style.getPropertyValue('-webkit-user-select') || ''
                ).toLowerCase();
                if (usVal === 'text' || usVal === 'all') {
                  tgt.style.removeProperty('user-select');
                }
                if (wusVal === 'text' || wusVal === 'all') {
                  tgt.style.removeProperty('-webkit-user-select');
                }
              }
            }
          } else if (mut.type === 'childList' && mut.addedNodes && mut.addedNodes.length > 0) {
            for (var n = 0; n < mut.addedNodes.length; n++) {
              var node = mut.addedNodes[n];
              if (node && node.nodeType === 1) {
                var tagName = String(node.tagName || '').toUpperCase();
                if (tagName === 'VIDEO') {
                  armVideoFiberTrap(node);
                } else if (node.querySelectorAll) {
                  var nestedVids = node.querySelectorAll('video');
                  for (var nv = 0; nv < nestedVids.length; nv++) {
                    armVideoFiberTrap(nestedVids[nv]);
                  }
                }
                if (tagName === 'STYLE' || tagName === 'LINK') {
                  var styleCheck = hasExplicitCopyUnlockerInjection();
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
        attributeFilter: ['style', 'data-ce-sel', 'data-allow-copy', 'allow-copy'],
      });
    }
  });

  try {
    if (navigator.serviceWorker && typeof navigator.serviceWorker.addEventListener === 'function') {
      navigator.serviceWorker.addEventListener('message', function (ev) {
        var md = ev && ev.data;
        if (md && typeof md === 'object' && md.t === 'LX_SW_LOCKDOWN') {
          triggerGlobalLockdown(md.reason || 'Protected media worker security lockdown');
        }
      });
    }
  } catch (_) {}

  window.addEventListener(
    'message',
    function (e) {
      if (lockedReason) return;
      try {
        var d = e && e.data;
        if (
          d &&
          typeof d === 'object' &&
          (d.__vl_capture ||
            d.__cat_catch ||
            d.type === 'LX_STREAM_FOUND' ||
            d.type === 'LX_REGISTER_STREAM')
        ) {
          triggerGlobalLockdown('Video stream capture extension broadcast detected');
        }
      } catch (_) {}
    },
    true
  );

  if (!isMobileEnv) {
    window.addEventListener('blur', function () {
      if (lockedReason || document.visibilityState === 'hidden') return;
      window.setTimeout(function () {
        if (!lockedReason && document.visibilityState === 'visible') {
          runFullInspectionSweep();
        }
      }, 250);
    });

    window.setInterval(function () {
      if (document.visibilityState === 'visible') {
        runFullInspectionSweep();
      }
    }, 1100);
  }
})();
