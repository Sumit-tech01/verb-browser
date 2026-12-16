export type AiErrorCode =
  | 'PROVIDER_UNAVAILABLE'
  | 'MODEL_NOT_FOUND'
  | 'MODEL_LOAD_FAILED'
  | 'WORKER_CRASHED'
  | 'WORKER_TIMEOUT'
  | 'CANCELLED'
  | 'INVALID_STRUCTURED_OUTPUT'
  | 'QUEUE_FULL'
  | 'UNTRUSTED_ENDPOINT'
  | 'VALIDATION_ERROR'
  | 'INTERNAL_ERROR';

export class AiRuntimeError extends Error {
  public readonly code: AiErrorCode;

  constructor(code: AiErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AiRuntimeError';
    this.code = code;
  }
}
