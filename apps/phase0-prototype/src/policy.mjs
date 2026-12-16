/**
 * Verb Guard — Deterministic Phase 0 Security & Agent Policy Engine.
 *
 * Website content is untrusted data. Only explicitly validated, bounded tool
 * proposals matching the current navigation epoch and non-sensitive targets
 * are permitted to execute.
 */

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

const ALLOWED_AGENT_TOOLS = new Set([
  'navigate',
  'observePage',
  'clickElement',
  'typeText',
  'scrollPage',
  'finishTask',
]);

const CONSEQUENTIAL_VERBS = /\b(submit|send|purchase|buy|pay|checkout|delete|remove|publish|post|apply)\b/i;
const SENSITIVE_FIELD_PATTERNS = /\b(password|passcode|otp|one[-_ ]?time|cvv|cvc|card[-_ ]?number|ssn|pin)\b/i;

/**
 * Validates and normalizes user or agent navigation URLs.
 * Rejects file://, javascript:, data:, vbscript:, and malformed URLs.
 */
export function validateNavigationUrl(rawInput) {
  if (typeof rawInput !== 'string') {
    return { ok: false, reason: 'URL must be a string.' };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, reason: 'URL cannot be empty.' };
  }

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    if (candidate.includes('.') && !candidate.includes(' ')) {
      candidate = `https://${candidate}`;
    } else {
      return {
        ok: true,
        url: `https://duckduckgo.com/?q=${encodeURIComponent(candidate)}`,
        classifiedAs: 'search',
      };
    }
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, reason: `Malformed URL: ${trimmed}` };
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return {
      ok: false,
      reason: `Blocked disallowed protocol "${parsed.protocol}". Only http: and https: are permitted.`,
    };
  }

  return { ok: true, url: parsed.toString(), classifiedAs: 'url' };
}

/**
 * Checks whether an observed DOM/AX element is a sensitive credential/payment field.
 */
export function isSensitiveElement(elementMeta) {
  if (!elementMeta) return false;
  const typeAttr = String(elementMeta.inputType || '').toLowerCase();
  const autoComplete = String(elementMeta.autocomplete || '').toLowerCase();
  const combinedLabel = [
    elementMeta.name || '',
    elementMeta.role || '',
    elementMeta.idAttr || '',
    elementMeta.nameAttr || '',
    autoComplete,
  ].join(' ');

  if (typeAttr === 'password') return true;
  if (autoComplete.includes('one-time-code') || autoComplete.includes('cc-')) return true;
  return SENSITIVE_FIELD_PATTERNS.test(combinedLabel);
}

/**
 * Deterministic policy evaluation for an LLM-proposed tool call.
 */
export function evaluateToolProposal(proposal, context) {
  if (!proposal || typeof proposal !== 'object') {
    return { allowed: false, decision: 'deny', reason: 'Malformed tool proposal object.' };
  }

  const { tool, args = {} } = proposal;
  if (!ALLOWED_AGENT_TOOLS.has(tool)) {
    return {
      allowed: false,
      decision: 'deny',
      reason: `Tool "${String(tool)}" is not in the bounded Verb Phase 0 tool registry.`,
    };
  }

  if (tool === 'navigate') {
    const check = validateNavigationUrl(args.url);
    if (!check.ok || check.classifiedAs !== 'url') {
      return { allowed: false, decision: 'deny', reason: check.reason || 'Invalid navigation URL.' };
    }
    if (context.allowedOrigins && context.allowedOrigins.length > 0) {
      const targetOrigin = new URL(check.url).origin;
      if (!context.allowedOrigins.includes(targetOrigin)) {
        return {
          allowed: false,
          decision: 'deny',
          reason: `Navigation to "${targetOrigin}" blocked outside task boundary (${context.allowedOrigins.join(', ')}).`,
        };
      }
    }
    return { allowed: true, decision: 'allow', normalizedUrl: check.url };
  }

  if (tool === 'clickElement' || tool === 'typeText') {
    if (typeof args.refId !== 'string' || !args.refId) {
      return { allowed: false, decision: 'deny', reason: 'Missing element refId.' };
    }
    const refRecord = context.elementRefs?.get(args.refId);
    if (!refRecord) {
      return { allowed: false, decision: 'deny', reason: `Unknown element reference "${args.refId}".` };
    }
    if (refRecord.navigationEpoch !== context.currentEpoch) {
      return {
        allowed: false,
        decision: 'deny',
        reason: `Stale element reference "${args.refId}" (epoch ${refRecord.navigationEpoch} !== ${context.currentEpoch}).`,
      };
    }

    if (tool === 'typeText') {
      if (typeof args.text !== 'string') {
        return { allowed: false, decision: 'deny', reason: 'typeText requires a string "text" argument.' };
      }
      if (isSensitiveElement(refRecord)) {
        return {
          allowed: false,
          decision: 'deny',
          reason: `Blocked typeText on sensitive field "${refRecord.name || refRecord.inputType}". Passwords/OTPs/payments stay under direct user control.`,
        };
      }
    }

    if (tool === 'clickElement' && CONSEQUENTIAL_VERBS.test(refRecord.name || '')) {
      return {
        allowed: false,
        decision: 'require_approval',
        reason: `Action on "${refRecord.name}" appears consequential and requires bound human approval.`,
      };
    }

    return { allowed: true, decision: 'allow', refRecord };
  }

  return { allowed: true, decision: 'allow' };
}
