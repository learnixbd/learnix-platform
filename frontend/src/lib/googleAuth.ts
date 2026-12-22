import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { apiFetch } from './api';

export interface GoogleAuthCredential {
  idToken?: string;
  accessToken?: string;
}

let cachedWebClientId: string | null = null;
let nativeInitialized = false;
let gsiScriptPromise: Promise<void> | null = null;

export async function getGoogleClientId(): Promise<string> {
  if (cachedWebClientId !== null) return cachedWebClientId;
  const fromEnv = (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID || '').trim();
  if (fromEnv) {
    cachedWebClientId = fromEnv;
    return fromEnv;
  }
  try {
    const cfg = await apiFetch<{ googleSignInEnabled: boolean; googleWebClientId: string }>('/auth/config');
    cachedWebClientId = cfg.googleWebClientId || '';
    return cachedWebClientId;
  } catch {
    return '';
  }
}

function loadGoogleGsiScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Sign-In is only available in a browser'));
  }

  const g = (window as unknown as { google?: { accounts?: { oauth2?: unknown } } }).google;
  if (g?.accounts?.oauth2) {
    return Promise.resolve();
  }

  if (gsiScriptPromise) {
    return gsiScriptPromise;
  }

  gsiScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById('google-gsi-script') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gsiScriptPromise = null;
          reject(new Error('Could not reach Google Sign-In servers'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.id = 'google-gsi-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gsiScriptPromise = null;
      script.remove();
      reject(new Error('Could not reach Google Sign-In servers'));
    };
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

// Preload GSI script in browser so clicking "Continue with Google" opens the popup synchronously
// without triggering browser popup blockers.
if (typeof window !== 'undefined' && !Capacitor.isNativePlatform()) {
  void loadGoogleGsiScript().catch(() => {});
  void getGoogleClientId().catch(() => {});
}

/**
 * Triggers Google Sign-In:
 * - On Android APK (Capacitor): opens the native Android Credential Manager / Google Account Picker.
 * - On Web (Desktop & Mobile Browsers): opens the standard Google OAuth2 Account Selection Popup
 *   every single time (no One-Tap cooldown, works reliably even after closing/reopening the popup).
 */
export function signInWithDeviceGoogle(): Promise<GoogleAuthCredential> {
  if (Capacitor.isNativePlatform()) {
    return (async () => {
      const webClientId = await getGoogleClientId();
      if (!webClientId) {
        throw new Error(
          'Google Sign-In Client ID is not configured yet. Add GOOGLE_WEB_CLIENT_ID in Render Environment Variables.'
        );
      }
      if (!nativeInitialized) {
        await SocialLogin.initialize({
          google: {
            webClientId,
          },
        });
        nativeInitialized = true;
      }

      const res = await SocialLogin.login({
        provider: 'google',
        options: {
          scopes: ['email', 'profile'],
        },
      });

      const result = res.result as { idToken?: string | null };
      if (!result?.idToken) {
        throw new Error('Google Sign-In did not return an ID token. Please try again.');
      }
      return { idToken: result.idToken };
    })();
  }

  const openOAuthPopup = (webClientId: string): Promise<GoogleAuthCredential> =>
    new Promise<GoogleAuthCredential>((resolve, reject) => {
      const g = (window as unknown as {
        google?: {
          accounts?: {
            oauth2?: {
              initTokenClient: (opts: {
                client_id: string;
                scope: string;
                prompt?: string;
                callback: (resp: {
                  access_token?: string;
                  error?: string;
                  error_description?: string;
                }) => void;
                error_callback?: (err: { type?: string; message?: string }) => void;
              }) => {
                requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
              };
            };
          };
        };
      }).google;

      if (!g?.accounts?.oauth2) {
        reject(new Error('Failed to load Google Sign-In popup service. Please refresh and try again.'));
        return;
      }

      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        fn();
      };

      const tokenClient = g.accounts.oauth2.initTokenClient({
        client_id: webClientId,
        scope: 'openid email profile',
        prompt: 'select_account',
        callback: (response) => {
          if (response.error) {
            finish(() =>
              reject(
                new Error(
                  response.error === 'access_denied'
                    ? 'Google Sign-In was cancelled. Click again to try.'
                    : response.error_description || 'Google Sign-In failed. Please try again.'
                )
              )
            );
            return;
          }
          if (response.access_token) {
            finish(() => resolve({ accessToken: response.access_token }));
          } else {
            finish(() => reject(new Error('Google Sign-In was cancelled.')));
          }
        },
        error_callback: (err) => {
          if (err?.type === 'popup_closed') {
            finish(() => reject(new Error('Sign-in window closed. Click "Continue with Google" to try again.')));
          } else if (err?.type === 'popup_failed_to_open') {
            finish(() =>
              reject(new Error('Popup was blocked by your browser. Please allow popups for this site and try again.'))
            );
          } else {
            finish(() => reject(new Error(err?.message || 'Google Sign-In failed. Please try again.')));
          }
        },
      });

      tokenClient.requestAccessToken({ prompt: 'select_account' });
    });

  // Fast synchronous path (zero await ticks) when preloaded -> never blocked by browser popup blockers
  const readyGoogle = (window as unknown as { google?: { accounts?: { oauth2?: unknown } } }).google;
  if (cachedWebClientId && readyGoogle?.accounts?.oauth2) {
    return openOAuthPopup(cachedWebClientId);
  }

  return (async () => {
    const [webClientId] = await Promise.all([getGoogleClientId(), loadGoogleGsiScript()]);
    if (!webClientId) {
      throw new Error(
        'Google Sign-In Client ID is not configured yet. Add GOOGLE_WEB_CLIENT_ID in Render Environment Variables.'
      );
    }
    return openOAuthPopup(webClientId);
  })();
}
