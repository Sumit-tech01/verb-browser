import { validateWebUrl } from '@verb/security';
import type { SiteAiPolicyRule } from '@verb/shared-types';

export interface CanonicalOriginCheck {
  ok: boolean;
  canonicalUrl?: string;
  origin?: string;
  hostname?: string;
  isLoopback?: boolean;
  reason?: string;
}

const PRIVATE_IPV4_CIDR =
  /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|169\.254\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})$/;

function isPrivateOrLoopbackHost(rawHost: string): { isPrivateLan: boolean; isLoopback: boolean } {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
    return { isPrivateLan: true, isLoopback: true };
  }
  if (PRIVATE_IPV4_CIDR.test(host)) {
    return { isPrivateLan: true, isLoopback: false };
  }
  if (
    host === '::' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:192.168.') ||
    /^::ffff:7f[0-9a-f]{2}:/i.test(host)
  ) {
    return { isPrivateLan: true, isLoopback: host === '::1' || host.startsWith('::ffff:127.') };
  }
  return { isPrivateLan: false, isLoopback: false };
}

/**
 * Strictly validates an autonomous-agent navigation or origin target against URL encoding,
 * embedded credentials, trailing dots, ambiguous IPv4/IPv6 forms, punycode mismatches,
 * and private LAN / unapproved loopback destinations.
 * Note: Does NOT restrict normal manual user browsing outside Autopilot.
 */
export function validateAgentUrlAndOrigin(
  rawUrl: string,
  permittedOrigins: string[]
): CanonicalOriginCheck {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, reason: 'Agent URL cannot be empty.' };
  }

  const trimmed = rawUrl.trim();
  // Reject raw percent-encoded control chars or double-encoded schemes
  if (/[\r\n\0]/.test(trimmed) || /%00|%0a|%0d/i.test(trimmed)) {
    return { ok: false, reason: 'URL contains forbidden control or null characters.' };
  }

  const base = validateWebUrl(trimmed);
  if (!base.ok || !base.url || base.isInternalNewTab) {
    return {
      ok: false,
      reason: base.reason || 'Disallowed protocol or internal URL for agent navigation.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(base.url);
  } catch {
    return { ok: false, reason: 'Malformed canonical URL.' };
  }

  // Reject embedded credentials (e.g. https://trusted.com@evil.example/)
  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: 'Embedded URL credentials (user:pass@host) are blocked in agent navigation.',
    };
  }

  // Reject trailing FQDN dot tricks (e.g. https://example.com./)
  if (parsed.hostname.endsWith('.')) {
    return {
      ok: false,
      reason: `Trailing-dot host "${parsed.hostname}" rejected to prevent canonical origin bypass.`,
    };
  }

  const netClass = isPrivateOrLoopbackHost(parsed.hostname);
  const canonicalOrigin = parsed.origin;
  const normalizedAllowed = new Set(
    permittedOrigins
      .map((o) => {
        try {
          return new URL(o).origin;
        } catch {
          return '';
        }
      })
      .filter(Boolean)
  );

  if (netClass.isPrivateLan && !normalizedAllowed.has(canonicalOrigin)) {
    return {
      ok: false,
      origin: canonicalOrigin,
      hostname: parsed.hostname,
      isLoopback: netClass.isLoopback,
      reason: netClass.isLoopback
        ? `Unauthorized loopback endpoint "${canonicalOrigin}" blocked for agent navigation.`
        : `Private local network / link-local destination "${canonicalOrigin}" blocked for agent navigation.`,
    };
  }

  if (normalizedAllowed.size > 0 && !normalizedAllowed.has(canonicalOrigin)) {
    return {
      ok: false,
      origin: canonicalOrigin,
      hostname: parsed.hostname,
      isLoopback: netClass.isLoopback,
      reason: `Origin "${canonicalOrigin}" is outside permitted task origins (${Array.from(normalizedAllowed).join(', ')}).`,
    };
  }

  // Reject punycode (xn--) destination unless the punycode origin itself was explicitly permitted
  if (parsed.hostname.toLowerCase().includes('xn--') && !normalizedAllowed.has(canonicalOrigin)) {
    return {
      ok: false,
      origin: canonicalOrigin,
      hostname: parsed.hostname,
      reason: `Internationalized/punycode origin "${canonicalOrigin}" requires explicit task authorization.`,
    };
  }

  return {
    ok: true,
    canonicalUrl: parsed.toString(),
    origin: canonicalOrigin,
    hostname: parsed.hostname,
    isLoopback: netClass.isLoopback,
  };
}

/**
 * Checks whether a redirect destination stayed inside authorized task origins.
 */
export function validateAgentRedirectTarget(
  initialOrigin: string,
  finalUrl: string,
  permittedOrigins: string[]
): CanonicalOriginCheck {
  const effectivePermitted =
    permittedOrigins.length > 0 ? permittedOrigins : [initialOrigin];
  return validateAgentUrlAndOrigin(finalUrl, effectivePermitted);
}

/**
 * Evaluates Verb Trust per-site AI rules against an origin and requested capability.
 */
export function evaluateSiteTrustRule(
  origin: string | null,
  actionKind: 'read_public' | 'read_account' | 'interact' | 'form_prep',
  sitePolicies?: SiteAiPolicyRule[]
): { allowed: boolean; reason?: string; rule?: SiteAiPolicyRule } {
  if (!origin || !sitePolicies || sitePolicies.length === 0) {
    return { allowed: true };
  }
  const cleanOrigin = (() => {
    try {
      return new URL(origin).origin;
    } catch {
      return origin;
    }
  })();

  const rule = sitePolicies.find((r) => r.origin === cleanOrigin);
  if (!rule) return { allowed: true };

  if (rule.accessLevel === 'ai_disabled') {
    return {
      allowed: false,
      rule,
      reason: `Verb Trust disabled AI & Autopilot access on ${cleanOrigin}.`,
    };
  }

  if (rule.accessLevel === 'read_only' && (actionKind === 'interact' || actionKind === 'form_prep')) {
    return {
      allowed: false,
      rule,
      reason: `Verb Trust restricts ${cleanOrigin} to read-only assistance (interactive/form tools blocked).`,
    };
  }

  if (actionKind === 'read_account' && !rule.grantAccountAccess) {
    return {
      allowed: false,
      rule,
      reason: `Account-page reading on ${cleanOrigin} requires explicit Verb Trust account access grant.`,
    };
  }

  if (actionKind === 'form_prep' && !rule.allowFormPrep) {
    return {
      allowed: false,
      rule,
      reason: `Verb Trust site policy disallows form preparation on ${cleanOrigin}.`,
    };
  }

  return { allowed: true, rule };
}
