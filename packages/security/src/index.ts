import { VERB_NEWTAB_URL, type SecureStorageReport } from '@verb/shared-types';

const ALLOWED_WEB_PROTOCOLS = new Set(['http:', 'https:']);
const BLOCKED_DANGEROUS_PROTOCOLS = new Set([
  'file:',
  'javascript:',
  'vbscript:',
  'data:',
  'filesystem:',
  'about:',
]);

export interface UrlValidationResult {
  ok: boolean;
  url?: string;
  origin?: string;
  isInternalNewTab?: boolean;
  reason?: string;
}

/**
 * Validates any URL before loading into a WebContentsView or opening a link.
 * Blocks file://, javascript:, data:, vbscript:, and unknown custom schemes.
 */
export function validateWebUrl(rawUrl: string): UrlValidationResult {
  if (typeof rawUrl !== 'string') {
    return { ok: false, reason: 'URL must be a string.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, reason: 'URL cannot be empty.' };
  }
  if (trimmed === VERB_NEWTAB_URL) {
    return { ok: true, url: VERB_NEWTAB_URL, isInternalNewTab: true };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: `Malformed URL: ${trimmed}` };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (BLOCKED_DANGEROUS_PROTOCOLS.has(protocol) || !ALLOWED_WEB_PROTOCOLS.has(protocol)) {
    return {
      ok: false,
      reason: `Blocked protocol "${protocol}". Only http: and https: are permitted in webviews.`,
    };
  }

  return {
    ok: true,
    url: parsed.toString(),
    origin: parsed.origin,
    isInternalNewTab: false,
  };
}

/**
 * Checks whether a candidate string looks like an explicit URL or domain.
 */
export function normalizeExplicitUrlCandidate(rawInput: string): UrlValidationResult | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (trimmed === VERB_NEWTAB_URL) {
    return { ok: true, url: VERB_NEWTAB_URL, isInternalNewTab: true };
  }

  // Hostname/IP pattern without whitespace (check before scheme regex so "localhost:3000" isn't treated as scheme "localhost:")
  if (
    !trimmed.includes(' ') &&
    (/^(localhost|\d{1,3}(?:\.\d{1,3}){3})(:\d+)?(\/.*)?$/i.test(trimmed) ||
      (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(:\d+)?(\/.*)?$/.test(trimmed) &&
        !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)))
  ) {
    const scheme = /^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(trimmed) ? 'http' : 'https';
    return validateWebUrl(`${scheme}://${trimmed}`);
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return validateWebUrl(trimmed);
  }

  return null;
}

export interface IpcSenderShape {
  senderId: number;
  senderFrameUrl: string;
  isMainFrame: boolean;
}

/**
 * Verifies that an IPC call originates from the trusted browser chrome window main frame.
 */
export function isTrustedChromeSender(
  sender: IpcSenderShape,
  trustedWindowWebContentsId: number
): boolean {
  if (sender.senderId !== trustedWindowWebContentsId) {
    return false;
  }
  if (!sender.isMainFrame) {
    return false;
  }
  // Allow bundled file:// renderer or electron-vite local dev server during development only.
  return (
    sender.senderFrameUrl.startsWith('file://') ||
    sender.senderFrameUrl.startsWith('http://localhost:') ||
    sender.senderFrameUrl.startsWith('http://127.0.0.1:')
  );
}

export type PermissionDecisionKind = 'prompt' | 'deny';

const PROMPTABLE_PERMISSIONS = new Set([
  'media',
  'geolocation',
  'notifications',
  'clipboard-sanitized-write',
  'fullscreen',
]);

const AUTO_DENIED_PERMISSIONS = new Set([
  'midi',
  'midiSysex',
  'openExternal',
  'hid',
  'serial',
  'usb',
  'window-management',
]);

/**
 * Evaluates website permission requests. Never silently grants sensitive hardware/OS permissions.
 */
export function classifyWebsitePermission(permission: string): PermissionDecisionKind {
  if (AUTO_DENIED_PERMISSIONS.has(permission)) {
    return 'deny';
  }
  if (PROMPTABLE_PERMISSIONS.has(permission)) {
    return 'prompt';
  }
  return 'deny';
}

/**
 * Evaluates Electron safeStorage backend availability and catches Linux basic_text fallback.
 */
export function evaluateSecureStorageBackend(params: {
  isEncryptionAvailable: boolean;
  backend: string;
  platform: string;
}): SecureStorageReport {
  const { isEncryptionAvailable, backend, platform } = params;
  const isInsecureLinuxFallback = platform === 'linux' && backend === 'basic_text';
  const safeToPersistSecrets = isEncryptionAvailable && !isInsecureLinuxFallback;

  let warning: string | null = null;
  if (!isEncryptionAvailable) {
    warning = 'OS secure storage encryption is unavailable; secrets cannot be persisted securely.';
  } else if (isInsecureLinuxFallback) {
    warning =
      'Linux keyring (libsecret/KWallet) is unavailable (backend: basic_text). Verb refuses silent plaintext secret fallback.';
  }

  return {
    isEncryptionAvailable,
    backend,
    platform,
    safeToPersistSecrets,
    warning,
  };
}

const SENSITIVE_QUERY_PARAMS = new Set([
  'token',
  'access_token',
  'id_token',
  'refresh_token',
  'code',
  'auth',
  'auth_token',
  'session',
  'session_id',
  'sid',
  'password',
  'passwd',
  'secret',
  'otp',
  'api_key',
  'apikey',
  'key',
  'signature',
  'sig',
  'x-amz-security-token',
]);

/**
 * Sanitizes URLs before persisting to browsing history.
 * Strips sensitive authentication/token parameters and checks excluded domains.
 */
export function sanitizeHistoryUrl(
  rawUrl: string,
  excludedDomains: string[] = []
): { eligible: boolean; sanitizedUrl?: string; domain?: string; reason?: string } {
  const valid = validateWebUrl(rawUrl);
  if (!valid.ok || !valid.url || valid.isInternalNewTab) {
    return { eligible: false, reason: 'Only regular http/https URLs are recorded in history.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(valid.url);
  } catch {
    return { eligible: false, reason: 'Malformed URL.' };
  }

  const host = parsed.hostname.toLowerCase();
  for (const rawEx of excludedDomains) {
    const ex = rawEx.trim().toLowerCase().replace(/^\*\./, '');
    if (!ex) continue;
    if (host === ex || host.endsWith(`.${ex}`)) {
      return { eligible: false, domain: host, reason: `Domain "${host}" is excluded from history.` };
    }
  }

  // Strip sensitive query params
  const keys = Array.from(parsed.searchParams.keys());
  for (const k of keys) {
    if (SENSITIVE_QUERY_PARAMS.has(k.toLowerCase())) {
      parsed.searchParams.set(k, '[REDACTED]');
    }
  }

  // Strip OAuth implicit-grant hash fragments containing tokens
  if (/(?:access_token|id_token|token|code)=/i.test(parsed.hash)) {
    parsed.hash = '';
  }

  return {
    eligible: true,
    sanitizedUrl: parsed.toString(),
    domain: host,
  };
}

/**
 * Safely sanitizes untrusted filenames from websites/imports to prevent path traversal.
 */
export function sanitizeUntrustedFilename(rawFilename: string, fallback = 'download.bin'): string {
  const base = rawFilename
    .replace(/\.\.+/g, '_')
    .replace(/[\0<>:"/\\|?*]+/g, '_')
    .replace(/^_+/, '')
    .trim();
  const bounded = base.slice(0, 180);
  return bounded && bounded !== '.' && bounded !== '..' ? bounded : fallback;
}

/**
 * Curated minimal baseline list of common third-party analytics/ad-beacon domains
 * used ONLY when the user explicitly opts into basic tracking protection in Privacy Center.
 * Limitation: This is a lightweight local list, not a full EasyList/uBO filter engine.
 */
const BASIC_TRACKER_HOSTS = new Set([
  'google-analytics.com',
  'www.google-analytics.com',
  'ssl.google-analytics.com',
  'googletagmanager.com',
  'doubleclick.net',
  'stats.g.doubleclick.net',
  'connect.facebook.net',
  'analytics.twitter.com',
  'bat.bing.com',
  'mc.yandex.ru',
  'scorecardresearch.com',
  'mixpanel.com',
  'api.mixpanel.com',
  'cdn.segment.com',
  'api.segment.io',
  'static.hotjar.com',
]);

export function isBasicTrackerDomain(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (BASIC_TRACKER_HOSTS.has(host)) return true;
    for (const tracker of BASIC_TRACKER_HOSTS) {
      if (host.endsWith(`.${tracker}`)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function redactAuditSecrets(text: string): string {
  return String(text || '')
    .replace(/\b(Bearer|Basic|Token)\s+[A-Za-z0-9._\-+/=]{8,}/gi, '$1 [REDACTED]')
    .replace(/\b(ghp|gho|sk|pk|xox[abp])_[A-Za-z0-9]{10,}/g, '$1_[REDACTED]')
    .replace(/(password|passcode|otp|token|secret|cvv|cookie)\s*[:=]\s*[^\s,;]{2,}/gi, '$1=[REDACTED]');
}

