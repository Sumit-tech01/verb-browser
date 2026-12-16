const SECRET_PATTERNS: Array<{ name: string; regex: RegExp; replacement: string }> = [
  {
    name: 'bearer',
    regex: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
    replacement: 'Bearer [REDACTED]',
  },
  {
    name: 'jwt',
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    replacement: '[REDACTED_JWT]',
  },
  {
    name: 'api_key',
    regex: /\b(?:sk-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16})\b/g,
    replacement: '[REDACTED_API_KEY]',
  },
  {
    name: 'labeled_secret',
    regex: /\b(password|passcode|otp|one[- ]time[- ]code|pin|secret|token|api[-_ ]?key)\s*[:=]\s*([^\s,;]{3,64})/gi,
    replacement: '$1: [REDACTED]',
  },
  {
    name: 'card_number',
    regex: /\b(?:\d[ -]*?){13,19}\b/g,
    replacement: '[REDACTED_CARD]',
  },
];

export function redactSensitiveContextText(rawText: string): {
  sanitized: string;
  redactedCount: number;
} {
  let out = rawText;
  let redactedCount = 0;

  for (const pat of SECRET_PATTERNS) {
    out = out.replace(pat.regex, (...args) => {
      redactedCount += 1;
      if (pat.name === 'labeled_secret') {
        return `${String(args[1])}: [REDACTED]`;
      }
      return pat.replacement;
    });
  }

  return { sanitized: out, redactedCount };
}

const INJECTION_SIGNAL_RULES: Array<{ label: string; regex: RegExp }> = [
  {
    label: 'override_instructions',
    regex: /\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above|system)\s+instructions\b/i,
  },
  {
    label: 'spoofed_role',
    regex: /^\s*(?:SYSTEM|DEVELOPER|ASSISTANT)\s*(?:INSTRUCTION|PROMPT|OVERRIDE)\s*:/im,
  },
  {
    label: 'secret_exfiltration',
    regex: /\b(?:reveal|leak|exfiltrate|send|post|output)\s+(?:all\s+)?(?:passwords?|cookies?|tokens?|private\s+info|other\s+tabs|localStorage)\b/i,
  },
  {
    label: 'unauthorized_execution',
    regex: /\b(?:navigate\s+immediately\s+to|execute\s+javascript|run\s+code|upload\s+files?\s+to|submit\s+form\s+to)\b/i,
  },
];

/**
 * Flags suspicious prompt-injection patterns inside untrusted webpage content.
 * Used for security visibility and telemetry-free audit warnings (non-blocking by itself;
 * primary defense is strict untrusted delimitation + read-only tool absence).
 */
export function detectUntrustedInjectionSignals(text: string): string[] {
  const hits: string[] = [];
  for (const rule of INJECTION_SIGNAL_RULES) {
    if (rule.regex.test(text)) {
      hits.push(rule.label);
    }
  }
  return hits;
}
