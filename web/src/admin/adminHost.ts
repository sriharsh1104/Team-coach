/**
 * Exact hostnames for the admin site. Compared after the URL parser
 * normalizes them, so a lookalike such as
 * `admin.sacredesports.com.evil.test` cannot match by prefix.
 */
export const ADMIN_DENIED_KEY = 'ses.adminDenied';

export const ADMIN_DENIED_MESSAGE =
  'This account is not a platform admin. Sign in with the Google account that was granted on the server.';

const ADMIN_HOSTS = new Set([
  'admin.sacredesports.com',
  'www.admin.sacredesports.com',
  'admin.localhost',
]);

export function isAdminHostname(hostname: string): boolean {
  const raw = hostname.trim().toLowerCase();
  if (!raw) return false;
  try {
    return ADMIN_HOSTS.has(new URL(`https://${raw}`).hostname);
  } catch {
    return false;
  }
}

/**
 * True on the admin site. In local dev, `?adminHost=1` sticks for the tab
 * so the login and dashboard can be opened on localhost. Production builds
 * ignore that flag.
 */
export function isAdminHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (isAdminHostname(window.location.hostname)) return true;
  if (!import.meta.env.DEV) return false;
  const flag = new URLSearchParams(window.location.search).get('adminHost');
  if (flag === '1') sessionStorage.setItem('ses.adminHost', '1');
  if (flag === '0') sessionStorage.removeItem('ses.adminHost');
  return sessionStorage.getItem('ses.adminHost') === '1';
}
