import axios, {
  AxiosError,
  AxiosRequestConfig,
  InternalAxiosRequestConfig,
} from 'axios';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { OFFLINE_ERROR_CODE, isOnline } from '../net/networkStatus';
import { haptic } from '../ui/haptics';
import { beginLoader, endLoader } from '../ui/loaderBus';
import {
  clearMaintenance,
  emitMaintenance,
  isMaintenanceActive,
} from '../ui/maintenanceBus';
import { emitToast } from '../ui/toastBus';
import { emitSessionExpired } from '../auth/sessionExpiredBus';
import {
  getOrCreateInstallationId,
  getToken,
  TOKEN_STORAGE_KEY,
} from '../storage/tokenStorage';
import { apiErrorMessage } from './apiErrorMessage';

/**
 * Per-request options callers may pass, including this file's own interceptor
 * flags. Exported because `AxiosRequestConfig` alone rejects the flags, so a
 * caller that wants to silence a toast could not type its own call.
 */
export type ApiRequestConfig = AxiosRequestConfig & {
  /** Skip the global API-error toaster for this one request. */
  skipErrorToast?: boolean;
  /** Skip the global SES loader overlay for this one request. */
  skipLoader?: boolean;
};

type RequestConfigWithFlags = InternalAxiosRequestConfig & {
  /** Set true to skip the global API-error toaster (e.g. silent /auth/me). */
  skipErrorToast?: boolean;
  /** Set true to skip the global SES loader overlay. */
  skipLoader?: boolean;
  __loaderStarted?: boolean;
};

function requestUrl(cfg?: RequestConfigWithFlags): string {
  return `${cfg?.baseURL ?? ''}${cfg?.url ?? ''}`;
}

function shouldSkipErrorToast(error: AxiosError): boolean {
  const cfg = error.config as RequestConfigWithFlags | undefined;
  if (cfg?.skipErrorToast) return true;
  // The offline banner is already on screen saying exactly this — one
  // toast per blocked request on top of it would just be noise.
  if (error.code === OFFLINE_ERROR_CODE) return true;
  // Bootstrapping session refresh — don't spam the UI on cold start / 401.
  if (requestUrl(cfg).includes('/auth/me')) return true;
  // Platform admins (and anyone pre-join) are allowed to have no guild —
  // several background calls 404 with this message by design. Surfaces that
  // as a toast read as a bug ("you are not a part of guild").
  if (error.response?.status === 404) {
    const msg = apiErrorMessage(error, '');
    if (/not part of (a )?(guild|org)/i.test(msg)) return true;
  }
  return false;
}

function shouldSkipLoader(cfg?: RequestConfigWithFlags): boolean {
  if (cfg?.skipLoader) return true;
  // Quiet background polls / session restore.
  if (requestUrl(cfg).includes('/auth/me')) return true;
  // GETs while navigating screens used to flash the full-screen SES loader
  // on every tap — skip them; mutations still show the delayed overlay.
  const method = (cfg?.method ?? 'get').toLowerCase();
  if (method === 'get' || method === 'head') return true;
  // Chat uses optimistic bubbles / its own progress UI. mark-read, mute,
  // star, send, media register, etc. were flashing SES every open/message.
  // Keep the overlay only for channel-avatar uploads (settings action).
  const url = requestUrl(cfg);
  if (url.includes('/chat/')) {
    if (url.includes('/meta/avatar')) return false;
    return true;
  }
  return false;
}

function metroHost(): string | null {
  // Expo Go / dev client: hostUri looks like "192.168.1.13:8081".
  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants as { manifest?: { debuggerHost?: string } }).manifest
      ?.debuggerHost ??
    null;
  if (!hostUri) return null;
  const host = hostUri.split(':')[0]?.trim();
  return host || null;
}

function resolveApiBaseUrl(): string {
  let configured =
    (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ??
    'http://localhost:3000';
  // `.env.development` uses 10.0.2.2 for the Android emulator. That address
  // is unreachable from Chrome / Expo web on the laptop — rewrite to localhost
  // so `npm start` → press `w` still hits the Nest API.
  if (Platform.OS === 'web' && configured.includes('10.0.2.2')) {
    return configured.replace('10.0.2.2', 'localhost');
  }
  // Physical phone / Expo Go: `localhost` is the phone itself, not the
  // laptop running Nest. Point API (and relative media URLs) at the same
  // machine Metro is served from.
  if (
    Platform.OS !== 'web' &&
    (configured.includes('localhost') || configured.includes('127.0.0.1'))
  ) {
    const host = metroHost();
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      configured = configured
        .replace('localhost', host)
        .replace('127.0.0.1', host);
    }
  }
  return configured;
}

export const apiBaseUrl = resolveApiBaseUrl();

/** Absolute CDN URLs (Cloudinary) stay as-is; relative API paths get the host. */
export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  // Absolute (CDN) and on-device URIs (optimistic chat bubbles show the
  // picked file while it uploads) are used as-is; only API-relative paths
  // get the base URL prefixed.
  if (/^(https?|file|content|ph|assets-library|data|blob):/i.test(url)) return url;
  return `${apiBaseUrl}${url}`;
}

// Re-exported so existing imports (tests, screens) keep working.
export { TOKEN_STORAGE_KEY };

export const apiClient = axios.create({
  baseURL: apiBaseUrl,
  // Physical devices hanging on a bad host (e.g. localhost baked into an APK
  // when .env.production was gitignored) used to leave cold start stuck forever.
  timeout: 15000,
  // Lets the backend mint a longer-lived access token for this app (see
  // MOBILE_ACCESS_TOKEN_EXPIRES_IN in auth.service.ts) — the web app has no
  // equivalent header, so it keeps whatever JWT_EXPIRES_IN is configured.
  // X-Device-Name labels the AuthSession row shown in Account Settings.
  headers: {
    'X-Client-Platform': 'mobile',
    'X-Device-Name':
      Platform.OS === 'ios'
        ? 'iPhone'
        : Platform.OS === 'android'
          ? 'Android'
          : 'Mobile Web',
  },
});

apiClient.interceptors.request.use(async (requestConfig) => {
  const cfg = requestConfig as RequestConfigWithFlags;
  if (!isOnline()) {
    // Fail now rather than sit on the 15s timeout: with no data connection
    // the request cannot succeed, and a tap that does nothing for fifteen
    // seconds reads as the app being broken rather than the network.
    throw new AxiosError('Offline', OFFLINE_ERROR_CODE, cfg, null);
  }
  const token = await getToken();
  if (token) {
    cfg.headers.Authorization = `Bearer ${token}`;
  }
  try {
    cfg.headers['X-Installation-Id'] = await getOrCreateInstallationId();
  } catch {
    // Session mint still works without it — just won't dedupe this install.
  }
  if (!shouldSkipLoader(cfg)) {
    beginLoader();
    cfg.__loaderStarted = true;
  }
  return cfg;
});

function hadBearerToken(cfg?: RequestConfigWithFlags): boolean {
  if (!cfg?.headers) return false;
  const raw =
    (cfg.headers as { Authorization?: string; authorization?: string })
      .Authorization ??
    (cfg.headers as { authorization?: string }).authorization;
  return typeof raw === 'string' && raw.toLowerCase().startsWith('bearer ');
}

/**
 * Wrong-password / OTP failures on login-style routes also return 401 but
 * those requests have no session Bearer — only a dead/revoked JWT should
 * kick the user to Login.
 *
 * Network blips / 502–504 during a backend deploy must NEVER clear the
 * session — users stay signed in and retry when the API is back.
 */
function shouldForceLocalLogout(error: AxiosError): boolean {
  // No HTTP response (deploy restart, DNS, airplane mode) → keep session.
  if (!error.response) return false;
  if (error.response.status !== 401) return false;
  const cfg = error.config as RequestConfigWithFlags | undefined;
  if (!hadBearerToken(cfg)) return false;
  const url = requestUrl(cfg);
  // Logging out with an already-revoked token is fine — still clear locally,
  // but don't treat challenge/login routes as session death.
  if (
    /\/auth\/(login|signup|google|forgot-password|reset-password|verify-email|resend-email|2fa\/verify)/i.test(
      url,
    )
  ) {
    return false;
  }
  return true;
}

/**
 * Collapse burst of reachability toasts (timeout / network blip) while the
 * phone briefly loses the API. 502/503 no longer toast — they flip the
 * full-screen maintenance lock instead.
 */
let lastGatewayToastAt = 0;
const GATEWAY_TOAST_COOLDOWN_MS = 8000;

function isMaintenanceStatus(status?: number): boolean {
  return status === 502 || status === 503;
}

function shouldSkipGatewaySpam(error: AxiosError): boolean {
  const status = error.response?.status;
  // Maintenance lock already covers these — never toast on top of it.
  if (isMaintenanceStatus(status) || isMaintenanceActive()) return true;
  const isTransient =
    status === 504 ||
    (!error.response &&
      (/network error/i.test(error.message ?? '') ||
        error.code === 'ECONNABORTED' ||
        error.code === 'ERR_NETWORK'));
  if (!isTransient) return false;
  const now = Date.now();
  if (now - lastGatewayToastAt < GATEWAY_TOAST_COOLDOWN_MS) return true;
  lastGatewayToastAt = now;
  return false;
}

apiClient.interceptors.response.use(
  (response) => {
    const cfg = response.config as RequestConfigWithFlags;
    if (cfg.__loaderStarted) endLoader();
    // Any successful response means the API is reachable again.
    if (isMaintenanceActive()) clearMaintenance();
    return response;
  },
  (error: AxiosError) => {
    const cfg = error.config as RequestConfigWithFlags | undefined;
    if (cfg?.__loaderStarted) endLoader();
    if (shouldForceLocalLogout(error)) {
      // Session ended elsewhere (or JWT expired) — leave the app, don't spam
      // the raw API error toast on top of the signed-out message.
      emitSessionExpired();
      return Promise.reject(error);
    }
    if (isMaintenanceStatus(error.response?.status)) {
      emitMaintenance();
      return Promise.reject(error);
    }
    if (!shouldSkipErrorToast(error) && !shouldSkipGatewaySpam(error)) {
      emitToast(apiErrorMessage(error));
      // A failed action should feel different from a successful one even if
      // the user's eyes are on the keyboard rather than the toast.
      haptic('error');
    }
    return Promise.reject(error);
  },
);
