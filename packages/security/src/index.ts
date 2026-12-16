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
