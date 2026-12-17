const SENSITIVE_FIELD_PATTERNS =
  /\b(password|passcode|passphrase|otp|one[-_ ]?time|2fa|mfa|pin|cvv|cvc|card[-_ ]?(?:number|num|code)|pan[-_ ]?num|ssn|secret|api[-_ ]?key|auth[-_ ]?token)\b/i;

const CONSEQUENTIAL_LABEL_PATTERNS =
  /\b(submit|send|purchase|buy|pay|checkout|place\s+order|delete|remove|erase|publish|post|apply|confirm\s+(?:order|payment|application)|upload\s+(?:resume|document|file)|transfer|sign\s+out|deactivate|close\s+account|update\s+(?:account|email|profile|settings?)|change\s+(?:account|email|password|settings?)|modify\s+(?:account|settings?)|save\s+changes)\b/i;

export interface ElementSensitivityInput {
  name?: string;
  role?: string;
  tagName?: string;
  inputType?: string;
  autocomplete?: string;
  idAttr?: string;
  nameAttr?: string;
  placeholderAttr?: string;
}

/**
 * Conservatively identifies sensitive credential, OTP, hidden, or payment fields.
 * Never claims 100% lexical coverage; enforces strict technical attribute rules first.
 */
export function isSensitiveFieldRecord(meta: ElementSensitivityInput | undefined): boolean {
  if (!meta) return false;
  const inputType = String(meta.inputType || '').toLowerCase().trim();
  const auto = String(meta.autocomplete || '').toLowerCase().trim();

  if (inputType === 'password' || inputType === 'hidden') {
    return true;
  }
  if (
    auto.includes('one-time-code') ||
    auto.includes('current-password') ||
    auto.includes('new-password') ||
    auto.includes('cc-')
  ) {
    return true;
  }

  const combined = [
    meta.name || '',
    meta.idAttr || '',
    meta.nameAttr || '',
    meta.placeholderAttr || '',
    auto,
  ].join(' ');

  return SENSITIVE_FIELD_PATTERNS.test(combined);
}

/**
 * Conservative detection of buttons, links, or form triggers likely to mutate external state.
 */
export function isConsequentialControlRecord(meta: ElementSensitivityInput | undefined): boolean {
  if (!meta) return false;
  const inputType = String(meta.inputType || '').toLowerCase().trim();
  const role = String(meta.role || '').toLowerCase().trim();
  const text = [meta.name || '', meta.idAttr || '', meta.nameAttr || ''].join(' ');

  if (inputType === 'submit' || inputType === 'file') {
    return true;
  }
  if ((role === 'button' || role === 'link' || role === 'menuitem') && CONSEQUENTIAL_LABEL_PATTERNS.test(text)) {
    return true;
  }
  return CONSEQUENTIAL_LABEL_PATTERNS.test(text);
}

/**
 * Detects likely login / authentication / CAPTCHA walls requiring manual user takeover.
 */
export function isAuthOrCaptchaLabel(text: string): boolean {
  return /\b(captcha|verify\s+you\s+are\s+human|i'?m\s+not\s+a\s+robot|two[- ]factor|enter\s+(?:otp|verification\s+code)|sign\s+in\s+with\s+(?:google|github|microsoft|linkedin))\b/i.test(
    text
  );
}
