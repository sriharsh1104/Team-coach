import axios from 'axios';

export const TOKEN_STORAGE_KEY = 'team_coach_access_token';
const INSTALLATION_ID_KEY = 'team_coach_installation_id';

export const apiBaseUrl =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ||
  'http://localhost:3000';

function getOrCreateInstallationId(): string {
  const existing = localStorage.getItem(INSTALLATION_ID_KEY);
  if (existing) return existing;
  const next =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  localStorage.setItem(INSTALLATION_ID_KEY, next);
  return next;
}

export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  return `${apiBaseUrl}${url}`;
}

export const apiClient = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'X-Client-Platform': 'web',
    'X-Device-Name': 'Web',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  try {
    config.headers['X-Installation-Id'] = getOrCreateInstallationId();
  } catch {
    // Login still works; same-browser dedupe just will not run.
  }
  return config;
});

function hadBearerToken(config: { headers?: unknown } | undefined): boolean {
  const headers = config?.headers as
    | { Authorization?: string; authorization?: string }
    | undefined;
  const raw = headers?.Authorization ?? headers?.authorization;
  return typeof raw === 'string' && raw.toLowerCase().startsWith('bearer ');
}

function requestUrl(config: { baseURL?: string; url?: string } | undefined) {
  return `${config?.baseURL ?? ''}${config?.url ?? ''}`;
}

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const cfg = error?.config;
    if (
      status === 401 &&
      hadBearerToken(cfg) &&
      !/\/auth\/(login|signup|google|forgot-password|reset-password|verify-email|resend-email|2fa\/verify)/i.test(
        requestUrl(cfg),
      )
    ) {
      // Dynamic import avoids a circular init with AuthContext.
      void import('../auth/sessionExpiredBus').then(({ emitSessionExpired }) => {
        emitSessionExpired();
      });
    }
    return Promise.reject(error);
  },
);
