import type { AiChatMessage } from './types.js';

export function estimateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(text.length / 3.6));
}

export function applyTokenBudget(
  messages: AiChatMessage[],
  contextLength: number,
  maxOutputTokens: number
): AiChatMessage[] {
  const availableInputTokens = Math.max(256, contextLength - maxOutputTokens - 64);
  const systemMsgs = messages.filter((m) => m.role === 'system');
  const otherMsgs = messages.filter((m) => m.role !== 'system');

  let usedTokens = systemMsgs.reduce((acc, m) => acc + estimateTokenCount(m.content), 0);
  const keptTail: AiChatMessage[] = [];

  for (let i = otherMsgs.length - 1; i >= 0; i--) {
    const msg = otherMsgs[i]!;
    const est = estimateTokenCount(msg.content);
    if (usedTokens + est <= availableInputTokens) {
      keptTail.unshift(msg);
      usedTokens += est;
    } else if (keptTail.length === 0) {
      const charLimit = Math.max(256, Math.floor((availableInputTokens - usedTokens) * 3.4));
      keptTail.unshift({
        role: msg.role,
        content: msg.content.slice(0, charLimit),
      });
      break;
    } else {
      break;
    }
  }

  return [...systemMsgs, ...keptTail];
}
