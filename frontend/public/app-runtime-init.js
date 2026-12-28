(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // Stamp pre-bundle survival token so main bundle detects if any DNR/filter rule blocked app-runtime-init.js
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

  // 1. CSP-compliant synchronous theme restoration + fingerprint-key scrubbing (`learnix_theme_v2` -> `__ui_cm_pref__`)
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

  var origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  var rawConsoleLog = window.console && typeof window.console.log === 'function' ? window.console.log : null;
  var rawConsoleDebug = window.console && typeof window.console.debug === 'function' ? window.console.debug : null;
  var rawConsoleTable = window.console && typeof window.console.table === 'function' ? window.console.table : null;
  var rawConsoleDir = window.console && typeof window.console.dir === 'function' ? window.console.dir : null;
  var rawConsoleClear = window.console && typeof window.console.clear === 'function' ? window.console.clear : null;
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
  var dynamicGuardClass = 'lx_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  var timerCanaryScheduled = false;
  var shortCircuitTimerScheduled = false;
  var blobCanaryScheduled = false;
  var dnrProbeScheduled = false;
  var nativeHasOwnStack = false;
  var nativeStackIsDataProp = false;
  var lastRightDownAt = 0;
  var lastInPageZeroButtonMoveAt = 0;
  var swallowedRightButtonStrike = 0;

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

  // True physical mobile device check (NEVER trusts `(pointer: coarse)` alone because Chrome DevTools
  // Responsive / Device Toolbar sets `(pointer: coarse)` on desktop Windows/Mac/Linux!).
  function isGenuinePhysicalMobile() {
    var plat = String((navigator && navigator.platform) || '');
    if (/^(Win32|Win64|MacIntel|MacPPC|Mac68K|Linux x86_64|Linux i686)$/i.test(plat)) {
      return false;
    }
    if (/Windows NT|Macintosh|X11; Linux x86_64|CrOS/i.test(ua)) {
      return false;
    }
    if (!/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) {
      return false;
    }
    // In desktop Chrome DevTools Device Emulation (even with iPhone/Pixel UA preset),
    // window.outerWidth remains the desktop browser window width (e.g. 1200-1920px) while screen.width/innerWidth is 360-430px.
    if (
      typeof window.outerWidth === 'number' &&
      window.outerWidth > 0 &&
      typeof window.screen === 'object' &&
      window.screen &&
      typeof window.screen.width === 'number' &&
      typeof window.screen.height === 'number' &&
      window.screen.width > 0 &&
      window.screen.height > 0
    ) {
      var maxPhysScreen = Math.max(window.screen.width, window.screen.height);
      if (window.outerWidth > maxPhysScreen + 80) {
        return false;
      }
    }
    if (
      typeof window.outerWidth === 'number' &&
      typeof window.innerWidth === 'number' &&
      window.outerWidth > 0 &&
      window.innerWidth > 0 &&
      window.outerWidth - window.innerWidth > 160
    ) {
      return false;
    }
    return true;
  }

  // Detects Chrome/Edge DevTools Device Toolbar ("Responsive" or mobile device preset emulation on desktop)
  function detectDevToolsDeviceEmulation() {
    try {
      var plat = String((navigator && navigator.platform) || '');
      var isDesktopOs =
        /^(Win32|Win64|MacIntel|Linux x86_64|Linux i686)$/i.test(plat) ||
        /Windows NT|Macintosh|X11; Linux x86_64|CrOS/i.test(ua);
      var hasCoarse =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

      if (
        typeof window.outerWidth === 'number' &&
        window.outerWidth > 0 &&
        typeof window.screen === 'object' &&
        window.screen &&
        window.screen.width > 0 &&
        window.screen.height > 0
      ) {
        // In DevTools Device Emulation (Docked OR Undocked), Blink overrides screen.width/height to the emulated
        // viewport (e.g. 400x512 or 390x844) while window.outerWidth stays at the host desktop window width (e.g. 1366/1920).
        // On a real device, a window can NEVER be wider than screen.width + 120 when pointer:coarse is active.
        if (hasCoarse && window.outerWidth > window.screen.width + 120) {
          return 'Developer tools responsive viewport emulation detected';
        }
        var maxScreenDim = Math.max(window.screen.width, window.screen.height);
        if (maxScreenDim <= 1024 && window.outerWidth > maxScreenDim + 120) {
          return 'Developer tools screen emulation detected';
        }
      }

      if (isDesktopOs && hasCoarse && typeof window.matchMedia === 'function') {
        var noHover = window.matchMedia('(hover: none)').matches;
        var noFinePointerAtAll = !window.matchMedia('(any-pointer: fine)').matches;
        var gapW = (window.outerWidth || 0) - (window.innerWidth || 0);
        var gapH = (window.outerHeight || 0) - (window.innerHeight || 0);
        if (noHover && noFinePointerAtAll && (gapW > 130 || gapH > 195)) {
          return 'Developer tools mobile device emulation detected';
        }
      }
    } catch (_) {}
    return null;
  }

  function isChromiumV8Engine() {
    if (/Firefox|FxiOS|CriOS|FxiOS/i.test(ua)) return false;
    return Boolean(window.chrome) || /Chrome\/|Chromium\/|Edg\/|OPR\//i.test(ua);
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

  function checkCrossRealmAndViewportGeometry() {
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
        var emulVerdict = detectDevToolsDeviceEmulation();
        if (!verdict && emulVerdict) {
          verdict = emulVerdict;
        }
        if (!verdict && !document.fullscreenElement && cleanWin) {
          var ow = typeof cleanWin.outerWidth === 'number' && cleanWin.outerWidth > 0 ? cleanWin.outerWidth : window.outerWidth;
          var oh = typeof cleanWin.outerHeight === 'number' && cleanWin.outerHeight > 0 ? cleanWin.outerHeight : window.outerHeight;
          var genuineMobile = isGenuinePhysicalMobile();
          if (
            !genuineMobile &&
            window.outerWidth > 0 &&
            window.outerHeight > 0 &&
            (Math.abs(ow - window.outerWidth) > 4 || Math.abs(oh - window.outerHeight) > 4)
          ) {
            verdict = 'Cross-realm viewport-spoofing inspect extension detected';
          } else if (ow > 0 && oh > 0 && window.innerWidth > 0 && window.innerHeight > 0) {
            var iw = window.innerWidth;
            var ih = window.innerHeight;
            // Even if pretending to be mobile, a real phone NEVER has outerWidth - innerWidth > 160
            if (genuineMobile) {
              if (ow - iw > 160) {
                verdict = 'Docked developer tools panel detected';
              }
            } else {
              var pEstFromY = Math.max(0.25, Math.max(1, oh - 92) / ih);
              var pEstFromX = Math.max(0.25, Math.max(1, ow - 16) / iw);
              var residualSidePx = ow - iw * pEstFromY;
              var residualBottomPx = oh - 92 - ih * pEstFromX;
              if ((ow - iw > 160 && residualSidePx > 165) || (oh - ih > 210 && residualBottomPx > 150)) {
                verdict = 'Docked developer tools panel detected';
              }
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
      st.textContent = '[data-lx-guard="1"]{-webkit-user-select:none;user-select:none;}';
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

    // Visible 2x2 optical canary (no aria-hidden, no data-lx-guard, opacity > 0, width > 1)
    // catches chrome.scripting.insertCSS & smart `:not([aria-hidden="true"])` user-select unlockers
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

  function hasInjectedUserSelectStyles() {
    try {
      if (document.querySelector('[data-ce-sel], [data-allow-copy], [allow-copy]')) {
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
        var inlineUs = rootEl.style && (rootEl.style.getPropertyValue('user-select') || rootEl.style.getPropertyValue('-webkit-user-select'));
        if (inlineUs === 'text' || inlineUs === 'all' || inlineUs === 'auto') {
          return 'Inline root user-select unlocker extension detected';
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

  /**
   * Modern V8 Inspector Active-Session Probe (Chromium Desktop only):
   * - Unlike legacy `div.id` getters (which Blink C++ now bypasses via direct attribute storage),
   *   V8's `V8ConsoleMessage::reportToFrontend` invokes `wrapTable` (reading own enumerable getters on row 0)
   *   and `descriptionForError` (reading `Error` own `message` / `stack` getters) SYNCHRONOUSLY whenever ANY
   *   DevTools session is attached — regardless of whether DevTools is Docked or Undocked (Separate Window),
   *   regardless of active panel (Elements / Network / Sources / Application / Console), and even when
   *   "Deactivate breakpoints" (Ctrl+F8) is turned ON!
   * - When DevTools is CLOSED, V8 merely stores `v8::Global<v8::Value>` without calling `reportToFrontend`,
   *   so getters execute 0 times (0% false positives).
   */
  var dynSeq = 1;

  // CSP-safe (no unsafe-eval required) 16-slot rotated native debugger matrix (>700 chars so timer/fn heuristics cannot strip)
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
    if (document.visibilityState === 'hidden') return null;
    try {
      dynSeq = (dynSeq + 1) >>> 0 || 1;
      var t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      executeNativeSlotTrap(dynSeq);
      var elapsed = (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - t0;
      if (elapsed >= 90) {
        return 'Developer tools active breakpoint pause detected';
      }
    } catch (_) {}
    return null;
  }

  function detectDevToolsActiveSession() {
    var emulHit = detectDevToolsDeviceEmulation();
    if (emulHit) return emulHit;
    var pauseHit = detectMainThreadDebuggerPause();
    if (pauseHit) return pauseHit;
    if (!isChromiumV8Engine()) return null;
    try {
      var opened = false;

      if (origConsoleTable && rawConsoleTable && isGenuineNativeMethod(rawConsoleTable, 'table') && !isNativeCallableProxied(rawConsoleTable)) {
        var row = {};
        Object.defineProperty(row, '_lx', {
          enumerable: true,
          configurable: true,
          get: function () {
            opened = true;
            return 1;
          },
        });
        origConsoleTable([row]);
      }

      if (!opened && origConsoleDebug && rawConsoleDebug && isGenuineNativeMethod(rawConsoleDebug, 'debug') && !isNativeCallableProxied(rawConsoleDebug)) {
        var errProbe = new Error();
        Object.defineProperty(errProbe, 'stack', {
          configurable: true,
          get: function () {
            opened = true;
            return '';
          },
        });
        origConsoleDebug(errProbe);
      }

      if (opened) {
        try {
          if (origConsoleClear) origConsoleClear();
        } catch (_) {}
        return 'Developer tools inspector session detected';
      }
    } catch (_) {}
    return null;
  }

  function isUnpatchedNativeFn(fn) {
    if (typeof fn !== 'function') return true;
    try {
      if ('prototype' in fn || Object.getOwnPropertyDescriptor(fn, 'prototype') !== undefined) {
        return false;
      }
      return fnToString.call(fn).indexOf('[native code]') !== -1;
    } catch (_) {
      return false;
    }
  }

  function detectBypassExtension() {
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
        return 'Video capture or security-bypass browser extension detected';
      }
    } catch (_) {}

    if (isToStringTampered()) {
      return 'Stealth prototype-masking extension detected';
    }

    try {
      var nativeChecks = [
        [window.eval, 'eval'],
        [window.setTimeout, 'setTimeout'],
        [window.setInterval, 'setInterval'],
        [window.requestAnimationFrame, 'requestAnimationFrame'],
        [Object.defineProperty, 'defineProperty'],
        [Object.getOwnPropertyDescriptor, 'getOwnPropertyDescriptor'],
        [window.EventTarget && window.EventTarget.prototype && window.EventTarget.prototype.addEventListener, 'addEventListener'],
        [window.Event && window.Event.prototype && window.Event.prototype.preventDefault, 'preventDefault'],
        [window.Event && window.Event.prototype && window.Event.prototype.stopImmediatePropagation, 'stopImmediatePropagation'],
        [window.Element && window.Element.prototype && window.Element.prototype.attachShadow, 'attachShadow'],
      ];
      for (var nc = 0; nc < nativeChecks.length; nc++) {
        var fnRef = nativeChecks[nc][0];
        var fnExpected = nativeChecks[nc][1];
        if (fnRef && !isGenuineNativeMethod(fnRef, fnExpected)) {
          return 'Core prototype tampering extension detected';
        }
      }

      if (
        (window.setTimeout && isNativeCallableProxied(window.setTimeout)) ||
        (window.setInterval && isNativeCallableProxied(window.setInterval))
      ) {
        return 'Proxy timer-hook bypass extension detected';
      }

      // Catch Proxy-wrapped console methods (e.g. Copy Enable main.js console probe neutralizer) before production noop runs
      var rawConsoles = [
        [rawConsoleLog, 'log'],
        [rawConsoleDebug, 'debug'],
        [rawConsoleTable, 'table'],
        [rawConsoleDir, 'dir'],
        [rawConsoleClear, 'clear'],
      ];
      for (var rc = 0; rc < rawConsoles.length; rc++) {
        var cFn = rawConsoles[rc][0];
        var cName = rawConsoles[rc][1];
        if (cFn && !cFn.__lx_noop__) {
          if (!isGenuineNativeMethod(cFn, cName) || isNativeCallableProxied(cFn)) {
            return 'Console hook bypass extension detected';
          }
        }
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
      if (window.Blob && window.Blob.prototype && window.Blob.prototype.constructor !== window.Blob) {
        return 'Blob constructor hook bypass extension detected';
      }
      if (window.Worker && window.Worker.prototype && window.Worker.prototype.constructor !== window.Worker) {
        return 'Worker constructor hook bypass extension detected';
      }
      if (window.Function && window.Function.prototype && window.Function.prototype.constructor !== window.Function) {
        return 'Function constructor hook bypass extension detected';
      }

      // Detect video-sniffer / stream-ripper MAIN-world hooks (e.g. Main Video Link Capture page_hook.js, Cat-Catch, FetchV, Stream Recorder)
      var syncMediaProtos = [
        window.ServiceWorker && window.ServiceWorker.prototype && window.ServiceWorker.prototype.postMessage,
        window.MessagePort && window.MessagePort.prototype && window.MessagePort.prototype.postMessage,
        window.XMLHttpRequest && window.XMLHttpRequest.prototype && window.XMLHttpRequest.prototype.open,
        window.XMLHttpRequest && window.XMLHttpRequest.prototype && window.XMLHttpRequest.prototype.send,
        window.MediaSource && window.MediaSource.prototype && window.MediaSource.prototype.addSourceBuffer,
        window.SourceBuffer && window.SourceBuffer.prototype && window.SourceBuffer.prototype.appendBuffer,
        window.URL && window.URL.revokeObjectURL,
      ];
      for (var sm = 0; sm < syncMediaProtos.length; sm++) {
        var sFn = syncMediaProtos[sm];
        if (sFn && !sFn.__lx_guard__ && (!isUnpatchedNativeFn(sFn) || isNativeCallableProxied(sFn))) {
          return 'Video link capture extension hook detected';
        }
      }

      var asyncMediaProtos = [
        window.fetch,
        window.postMessage,
        window.Response && window.Response.prototype && window.Response.prototype.arrayBuffer,
        window.Response && window.Response.prototype && window.Response.prototype.text,
        window.Response && window.Response.prototype && window.Response.prototype.json,
        window.HTMLMediaElement && window.HTMLMediaElement.prototype && window.HTMLMediaElement.prototype.play,
        window.HTMLMediaElement && window.HTMLMediaElement.prototype && window.HTMLMediaElement.prototype.load,
        window.crypto && window.crypto.subtle && window.crypto.subtle.importKey,
        window.crypto && window.crypto.subtle && window.crypto.subtle.decrypt,
        window.crypto && window.crypto.subtle && window.crypto.subtle.deriveBits,
        window.crypto && window.crypto.subtle && window.crypto.subtle.sign,
      ];
      for (var am = 0; am < asyncMediaProtos.length; am++) {
        var aFn = asyncMediaProtos[am];
        if (aFn && !isUnpatchedNativeFn(aFn)) {
          return 'Stream capture network/crypto hook extension detected';
        }
      }

      if (window.HTMLMediaElement && window.HTMLMediaElement.prototype) {
        var mediaSrcDesc = Object.getOwnPropertyDescriptor(window.HTMLMediaElement.prototype, 'src');
        if (mediaSrcDesc && mediaSrcDesc.set && (!isUnpatchedNativeFn(mediaSrcDesc.set) || isNativeCallableProxied(mediaSrcDesc.set))) {
          return 'Media element src-capture extension detected';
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
        if (!guardSentinel.hasAttribute('data-lx-guard-handlers')) {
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
    title.style.cssText = 'margin:0 0 10px;font-size:21px;font-weight:800;color:#ffffff;line-height:1.3;';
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

  function runDnrScriptBlockCanary() {
    if (dnrProbeScheduled || lockedReason || !origFetch) return;
    dnrProbeScheduled = true;
    try {
      var parent = document.head || document.documentElement;
      if (!parent) return;
      var s = document.createElement('script');
      s.async = true;
      s.src = '/shield-boot.js?v=1.0.38&p=' + Date.now().toString(36);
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

  function runShortCircuitTimerCanary() {
    if (shortCircuitTimerScheduled || lockedReason) return;
    if (document.visibilityState === 'hidden') return;
    shortCircuitTimerScheduled = true;
    try {
      var ran = false;
      window.setTimeout(function () {
        ran = true;
        switch (Math.random() > 2 ? 1 : 0) {
          case 1:
            debugger;
            break;
          default:
            break;
        }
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

  function runFullInspectionSweep() {
    if (lockedReason) {
      renderLockdownOverlay();
      return;
    }
    ensureSentinel();
    var hit =
      detectBypassExtension() ||
      checkCrossRealmAndViewportGeometry() ||
      detectDevToolsActiveSession();
    if (hit) {
      triggerGlobalLockdown(hit);
    }
  }

  ensureSentinel();
  var immediateHit =
    detectBypassExtension() ||
    checkCrossRealmAndViewportGeometry() ||
    detectDevToolsActiveSession();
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

  // Track trusted right-button press & detect ISOLATED-world right-click swallowing via pointerrawupdate/pointermove bitmask
  function recordRightPress(e) {
    if (e && e.isTrusted && e.button === 2) {
      lastRightDownAt = Date.now();
      swallowedRightButtonStrike = 0;
    }
  }
  window.addEventListener('pointerdown', recordRightPress, true);
  window.addEventListener('mousedown', recordRightPress, true);

  function observePointerButtonsBitmask(e) {
    if (!e || !e.isTrusted || lockedReason) return;
    var btns = typeof e.buttons === 'number' ? e.buttons : 0;
    var now = Date.now();
    if (btns === 0) {
      lastInPageZeroButtonMoveAt = now;
      return;
    }
    if ((btns & 2) === 2) {
      // Right mouse button is physically held inside the viewport right after moving inside the viewport with 0 buttons,
      // yet pointerdown(2)/mousedown(2) never arrived in MAIN world -> an ISOLATED-world extension swallowed it!
      if (lastInPageZeroButtonMoveAt > 0 && now - lastInPageZeroButtonMoveAt < 650 && now - lastRightDownAt > 1200) {
        swallowedRightButtonStrike += 1;
        lastInPageZeroButtonMoveAt = 0;
        if (swallowedRightButtonStrike >= 1) {
          triggerGlobalLockdown('Trusted right-click interception extension detected');
        }
      }
    }
  }
  window.addEventListener('pointerrawupdate', observePointerButtonsBitmask, true);
  window.addEventListener('pointermove', observePointerButtonsBitmask, true);
  window.addEventListener('mousemove', observePointerButtonsBitmask, true);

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

  // Instant Focus-Transition Sweep: fires immediately when focus jumps from page to DevTools (F12 / Ctrl+Shift+I / Right-Click -> Inspect / Browser Menu)
  window.addEventListener('blur', function () {
    if (lockedReason || document.visibilityState === 'hidden') return;
    var delays = [35, 160, 380, 750];
    for (var di = 0; di < delays.length; di++) {
      window.setTimeout(function () {
        if (!lockedReason && document.visibilityState !== 'hidden') {
          runFullInspectionSweep();
        }
      }, delays[di]);
    }
  });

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

  document.addEventListener('selectionchange', function () {
    if (lockedReason) return;
    try {
      var sel = window.getSelection && window.getSelection();
      if (!sel || sel.isCollapsed || !String(sel.toString() || '').trim()) return;
      var rootEl = document.getElementById('root');
      if (!rootEl) return;
      var anchor = sel.anchorNode;
      var focus = sel.focusNode;
      var insideRoot = Boolean((anchor && rootEl.contains(anchor)) || (focus && rootEl.contains(focus)));
      if (!insideRoot) return;
      if (isEditableTarget(anchor) || isEditableTarget(focus)) return;
      var anchorEl = anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement);
      if (anchorEl && anchorEl.closest && anchorEl.closest('[data-lx-selectable="true"], [data-lx-allow-select]')) {
        return;
      }
      try {
        sel.removeAllRanges();
      } catch (_) {}
      triggerGlobalLockdown('Unauthorized text-selection unlocker detected');
    } catch (_) {}
  });

  window.addEventListener(
    'contextmenu',
    function (e) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    },
    true
  );

  ['copy', 'cut', 'dragstart', 'selectstart'].forEach(function (evName) {
    window.addEventListener(
      evName,
      function (e) {
        var tgt = e.target;
        var el = tgt && (tgt.nodeType === 1 ? tgt : tgt.parentElement);
        if (el && el.closest && el.closest('[data-lx-selectable="true"], [data-lx-allow-select]')) {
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
      var viewOrSave = Boolean(ctrlOrMeta && !e.shiftKey && (key === 'u' || key === 's' || key === 'p'));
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

  var armedFiberNodes = typeof WeakSet === 'function' ? new WeakSet() : null;
  function makeRandomReactSuffix() {
    var s = '';
    while (s.length < 11) {
      s += Math.random().toString(36).slice(2);
    }
    return s.replace(/lx/gi, 'm7').slice(0, 11);
  }
  var fiberTrapKeys = [
    '__reactContainer$' + makeRandomReactSuffix(),
    '__reactFiber$' + makeRandomReactSuffix(),
    '__reactInternalInstance$' + makeRandomReactSuffix(),
  ];

  function armFiberScraperTrap(el) {
    if (!el || typeof Object.defineProperty !== 'function') return;
    if (armedFiberNodes) {
      if (armedFiberNodes.has(el)) return;
      armedFiberNodes.add(el);
    }
    for (var i = 0; i < fiberTrapKeys.length; i++) {
      var k = fiberTrapKeys[i];
      try {
        if (!Object.prototype.hasOwnProperty.call(el, k)) {
          Object.defineProperty(el, k, {
            configurable: true,
            enumerable: false,
            get: function () {
              triggerGlobalLockdown('React Fiber memory-scraping video capture extension detected');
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

  // Pre-React microtask observer: ensures trap keys are defined at index 0 on #root and body BEFORE React mounts
  if (typeof MutationObserver !== 'undefined' && document.documentElement) {
    var preRootMo = new MutationObserver(function () {
      var r = document.getElementById('root');
      if (r) armFiberScraperTrap(r);
      if (document.body) {
        armFiberScraperTrap(document.body);
        if (document.body.firstElementChild) {
          armFiberScraperTrap(document.body.firstElementChild);
        }
      }
      if (r && document.body) {
        preRootMo.disconnect();
      }
    });
    preRootMo.observe(document.documentElement, { childList: true, subtree: true });
  }

  document.addEventListener('DOMContentLoaded', function () {
    armFiberScraperTrap(document.getElementById('root'));
    armFiberScraperTrap(document.body);
    runFullInspectionSweep();
    if (lockedReason) return;

    if (typeof MutationObserver !== 'undefined' && document.documentElement) {
      var mo = new MutationObserver(function (mutations) {
        if (lockedReason) {
          renderLockdownOverlay();
          return;
        }
        if (guardSentinel && guardSentinel.isConnected) {
          if (!guardSentinel.hasAttribute('data-lx-guard-handlers')) {
            triggerGlobalLockdown('DOM security-stripping extension detected');
            return;
          }
        }
        if (Array.isArray(mutations)) {
          for (var m = 0; m < mutations.length; m++) {
            var mut = mutations[m];
            if (mut.type === 'attributes') {
              if (
                mut.attributeName === 'data-ce-sel' ||
                mut.attributeName === 'data-allow-copy' ||
                mut.attributeName === 'allow-copy'
              ) {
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
                  !isEditableTarget(tgt)
                ) {
                  var usVal = String(tgt.style.getPropertyValue('user-select') || '').toLowerCase();
                  var wusVal = String(tgt.style.getPropertyValue('-webkit-user-select') || '').toLowerCase();
                  if (
                    usVal === 'text' ||
                    usVal === 'all' ||
                    usVal === 'auto' ||
                    wusVal === 'text' ||
                    wusVal === 'all' ||
                    wusVal === 'auto'
                  ) {
                    triggerGlobalLockdown('Inline user-select unlocker extension detected');
                    return;
                  }
                }
              }
            } else if (mut.type === 'childList' && mut.addedNodes && mut.addedNodes.length > 0) {
              for (var n = 0; n < mut.addedNodes.length; n++) {
                var node = mut.addedNodes[n];
                if (node && node.nodeType === 1) {
                  var tagName = String(node.tagName || '').toUpperCase();
                  if (tagName === 'VIDEO') {
                    armFiberScraperTrap(node);
                  } else if (node.querySelectorAll) {
                    var nestedVids = node.querySelectorAll('video');
                    for (var nv = 0; nv < nestedVids.length; nv++) {
                      armFiberScraperTrap(nestedVids[nv]);
                    }
                  }
                  if (tagName === 'STYLE' || tagName === 'LINK') {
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
        }
      });
      mo.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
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

  window.addEventListener('resize', function () {
    if (lockedReason) return;
    runFullInspectionSweep();
  });

  window.setInterval(function () {
    runFullInspectionSweep();
  }, 650);
})();
