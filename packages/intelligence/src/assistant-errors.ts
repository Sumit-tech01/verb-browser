export type AssistantErrorCode =
  | 'AI_DISABLED'
  | 'NO_MODEL_AVAILABLE'
  | 'PRIVATE_WINDOW_PERSISTENCE_BLOCKED'
  | 'CROSS_PROFILE_FORBIDDEN'
  | 'CONVERSATION_NOT_FOUND'
  | 'SOURCE_NOT_FOUND'
  | 'CONTEXT_TOO_LARGE'
  | 'REQUEST_NOT_FOUND'
  | 'INVALID_INPUT'
  | 'RUNTIME_ERROR';

export class AssistantError extends Error {
  constructor(
    public readonly code: AssistantErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'AssistantError';
  }
}
