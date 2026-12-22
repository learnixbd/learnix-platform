import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { apiFetch } from './api';

let cachedWebClientId: string | null = null;
let nativeInitialized = false;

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

/**
 * Triggers Google Sign-In:
 * - On Android APK (Capacitor): opens the native Android Credential Manager / Google Account Picker
 *   so users can log in directly with the Google account signed in on their device.
 * - On Web: uses Google Identity Services (GSI) popup/One-Tap.
 */
export async function signInWithDeviceGoogle(): Promise<string> {
  const webClientId = await getGoogleClientId();
  if (!webClientId) {
    throw new Error(
      'Google Sign-In Client ID is not configured yet. Add GOOGLE_WEB_CLIENT_ID in Render Environment Variables.'
    );
  }

  if (Capacitor.isNativePlatform()) {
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
    return result.idToken;
  }

  // Web fallback using Google Identity Services (accounts.google.com/gsi/client)
  return new Promise<string>((resolve, reject) => {
    const loadGsi = () => {
      const g = (window as unknown as {
        google?: {
          accounts?: {
            id?: {
              initialize: (opts: {
                client_id: string;
                callback: (resp: { credential?: string }) => void;
                ux_mode?: string;
              }) => void;
              prompt: (cb?: (n: { isNotDisplayed?: () => boolean; isSkippedMoment?: () => boolean }) => void) => void;
            };
          };
        };
      }).google;

      if (!g?.accounts?.id) {
        reject(new Error('Failed to load Google Identity Services'));
        return;
      }

      g.accounts.id.initialize({
        client_id: webClientId,
        callback: (response) => {
          if (response.credential) {
            resolve(response.credential);
          } else {
            reject(new Error('Google Sign-In was cancelled'));
          }
        },
      });

      g.accounts.id.prompt((notification) => {
        if (notification.isNotDisplayed?.() || notification.isSkippedMoment?.()) {
          reject(
            new Error(
              'Google One-Tap prompt was dismissed or blocked by browser settings. Ensure third-party sign-in is allowed or use the Android app.'
            )
          );
        }
      });
    };

    if (document.getElementById('google-gsi-script')) {
      loadGsi();
      return;
    }

    const script = document.createElement('script');
    script.id = 'google-gsi-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = loadGsi;
    script.onerror = () => reject(new Error('Could not reach Google Sign-In servers'));
    document.head.appendChild(script);
  });
}
