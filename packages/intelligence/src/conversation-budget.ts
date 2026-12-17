import { estimateTokenCount } from '@verb/ai-runtime';
import { allocateMultiSourceBudget } from '@verb/context-engine';
import type { ContextSourceRecord, ConversationMessageRecord } from '@verb/shared-types';

export interface BudgetPlan {
  historyTail: ConversationMessageRecord[];
  budgetedSources: ContextSourceRecord[];
  budgetSummary: {
    contextLimitTokens: number;
    reservedOutputTokens: number;
    estimatedPromptTokens: number;
    truncatedSources: number;
  };
  truncationNotice: string | null;
}

export function planConversationBudget(input: {
  history: ConversationMessageRecord[];
  sources: ContextSourceRecord[];
  currentPrompt: string;
  contextLimitTokens: number;
  reservedOutputTokens: number;
}): BudgetPlan {
  const safeContextLimit = Math.max(1024, input.contextLimitTokens);
  const safeReservedOutput = Math.min(Math.floor(safeContextLimit * 0.4), Math.max(128, input.reservedOutputTokens));

  const systemOverheadTokens = 260;
  const userPromptTokens = estimateTokenCount(input.currentPrompt);
  const maxHistoryTokens = Math.max(
    180,
    Math.floor((safeContextLimit - safeReservedOutput - systemOverheadTokens - userPromptTokens) * 0.4)
  );

  const validHistory = input.history.filter(
    (m) => m.status === 'completed' || m.status === 'interrupted'
  );
  const keptHistory: ConversationMessageRecord[] = [];
  let usedHistoryTokens = 0;

  for (let i = validHistory.length - 1; i >= 0; i--) {
    const msg = validHistory[i]!;
    const est = estimateTokenCount(msg.content);
    if (usedHistoryTokens + est <= maxHistoryTokens) {
      keptHistory.unshift(msg);
      usedHistoryTokens += est;
    } else {
      break;
    }
  }

  const activeSources = input.sources.filter((s) => !s.stale);
  const allocation = allocateMultiSourceBudget(
    activeSources,
    safeContextLimit,
    safeReservedOutput,
    usedHistoryTokens + userPromptTokens
  );

  const truncated = allocation.budgetedSources.filter((s) => s.truncated || s.coveragePct < 100);
  let truncationNotice: string | null = null;
  if (truncated.length > 0) {
    const parts = truncated.map((s) => `${s.sourceLabel} (${s.coveragePct}% covered)`);
    truncationNotice = `Partial page context provided within model window: ${parts.join(', ')}.`;
  }

  return {
    historyTail: keptHistory,
    budgetedSources: allocation.budgetedSources,
    budgetSummary: {
      contextLimitTokens: safeContextLimit,
      reservedOutputTokens: safeReservedOutput,
      estimatedPromptTokens: allocation.estimatedPromptTokens,
      truncatedSources: allocation.truncatedSources,
    },
    truncationNotice,
  };
}
