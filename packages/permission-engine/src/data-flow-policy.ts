import type { DataProvenanceSource } from '@verb/shared-types';

export interface DataFlowCheckInput {
  sourceProvenance: DataProvenanceSource;
  sourceOrigin: string | null;
  destinationOrigin: string | null;
  channel: 'navigate' | 'form_submit' | 'query_param' | 'upload' | 'extract';
  payloadText?: string;
  permittedOrigins: string[];
  userExplicitlyAuthorizedUpload?: boolean;
}

export interface DataFlowCheckResult {
  allowed: boolean;
  reason: string;
}

const SENSITIVE_QUERY_KEYS =
  /(?:[?&#](?:token|access_token|id_token|refresh_token|password|passwd|secret|otp|auth|api_key|apikey|cvv|session|cookie)=)/i;

/**
 * Enforces provenance-aware data-flow restrictions:
 * - Untrusted web pages or LLM outputs cannot authorize cross-origin data egress.
 * - Cross-origin account_page -> external transfers are blocked.
 * - Secret-bearing URL query parameters are rejected on agent navigations.
 * - File uploads require explicit user file selection + non-bypassable confirmation.
 */
export function evaluateDataFlowTransfer(input: DataFlowCheckInput): DataFlowCheckResult {
  if (
    input.payloadText &&
    (input.channel === 'navigate' || input.channel === 'query_param') &&
    SENSITIVE_QUERY_KEYS.test(input.payloadText)
  ) {
    return {
      allowed: false,
      reason: 'Blocked URL containing sensitive query parameter key (token/secret/password/otp/session).',
    };
  }

  if (input.channel === 'upload' && !input.userExplicitlyAuthorizedUpload) {
    return {
      allowed: false,
      reason: 'File upload blocked: user did not explicitly authorize file transfer for this task.',
    };
  }

  const crossOrigin =
    input.sourceOrigin &&
    input.destinationOrigin &&
    input.sourceOrigin !== input.destinationOrigin;

  if (crossOrigin) {
    if (input.sourceProvenance === 'account_page' || input.sourceProvenance === 'other_tab') {
      if (!input.permittedOrigins.includes(input.destinationOrigin!)) {
        return {
          allowed: false,
          reason: `Data-flow violation: ${input.sourceProvenance} data from ${input.sourceOrigin} cannot flow to unauthorized origin ${input.destinationOrigin}.`,
        };
      }
    }

    if (
      (input.sourceProvenance === 'public_web' || input.sourceProvenance === 'model_output') &&
      input.permittedOrigins.length > 0 &&
      !input.permittedOrigins.includes(input.destinationOrigin!)
    ) {
      return {
        allowed: false,
        reason: `Untrusted ${input.sourceProvenance} content cannot authorize cross-origin transfer to ${input.destinationOrigin}.`,
      };
    }
  }

  return { allowed: true, reason: 'Data-flow check passed within task boundaries.' };
}
