import type { IntentResult } from '@verb/shared-types';
import type { AssistantService } from './assistant-service.js';

export interface RouteIntentAskOptions {
  profileId: string;
  isPrivateWindow: boolean;
  intent: Extract<IntentResult, { kind: 'ask' }>;
  activeTabId: string | null;
  allTabIds: string[];
}

export async function routeAskIntentToAssistant(
  service: AssistantService,
  options: RouteIntentAskOptions
): Promise<void> {
  const convSnapshot = await service.createConversation(
    options.profileId,
    options.isPrivateWindow,
    {
      title: options.intent.prompt.slice(0, 60),
      taskMode: options.intent.suggestedTaskMode,
    }
  );
  const convId = convSnapshot.activeConversationId ?? undefined;

  if (options.intent.suggestCompareTabs && options.allTabIds.length >= 2) {
    await service.attachTabs(options.profileId, options.isPrivateWindow, {
      conversationId: convId,
      tabIds: options.allTabIds.slice(0, 4),
      sourceType: 'tab_comparison',
    });
  } else if (options.intent.suggestAttachCurrentPage && options.activeTabId) {
    await service.attachTabs(options.profileId, options.isPrivateWindow, {
      conversationId: convId,
      tabIds: [options.activeTabId],
      sourceType: 'webpage',
    });
  }

  await service.sendMessage(options.profileId, options.isPrivateWindow, {
    conversationId: convId,
    prompt: options.intent.prompt,
    taskMode: options.intent.suggestedTaskMode,
  });
}
