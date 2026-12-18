import crypto from 'node:crypto';
import { resolveExecutionConfig } from '@verb/ai-runtime';
import type {
  AssistantLanguage,
  AssistantModelRecommendation,
  AssistantPreferences,
  AssistantSnapshot,
  ContextSourceRecord,
  ContextSourceType,
  ConversationMessageRecord,
  VerbLensAction,
} from '@verb/shared-types';
import { AssistantError } from './assistant-errors.js';
import {
  buildSelectionSource,
  checkAndRefreshStaleness,
  extractAndBuildSourcesFromTabs,
} from './context-builder.js';
import { planConversationBudget } from './conversation-budget.js';
import { ConversationManager } from './conversation-manager.js';
import {
  buildModelRecommendations,
  resolveEffectiveModelSelection,
} from './model-recommendations.js';
import { evaluateAssistantOutput } from './output-validator.js';
import { buildAssistantPrompt } from './prompt-builder.js';
import { ResponseStreamCoordinator } from './response-stream.js';
import type { AssistantSendOptions, AssistantServiceOptions, AttachTabsResult } from './types.js';

export class AssistantService {
  private readonly conversations: ConversationManager;
  private readonly streams = new ResponseStreamCoordinator();

  constructor(private readonly opts: AssistantServiceOptions) {
    this.conversations = new ConversationManager(opts.database);
  }

  private async getRecommendationsAndSelectedModel(profileId: string): Promise<{
    recommendations: AssistantModelRecommendation[];
    selected: { provider: 'embedded' | 'ollama'; modelId: string } | null;
  }> {
    const installed = this.opts.database.listInstalledModels();
    const settings = this.opts.database.getAiRuntimeSettings(profileId);
    const prefs = this.opts.database.getAssistantPreferences(profileId);
    const ollamaAvail = await this.opts.aiRuntime
      .getProvider('ollama')
      .detectAvailability()
      .catch(() => undefined);

    const recommendations = buildModelRecommendations({
      installedModels: installed,
      ollamaAvailability: ollamaAvail,
    });
    const selected = resolveEffectiveModelSelection({
      settings,
      lockedModelId: prefs.lockedModelId,
      installedModels: installed,
      ollamaAvailability: ollamaAvail,
    });
    return { recommendations, selected };
  }

  private getExecutionLimits(profileId: string): {
    contextLimitTokens: number;
    reservedOutputTokens: number;
  } {
    const settings = this.opts.database.getAiRuntimeSettings(profileId);
    const profiles = this.opts.database.listAiPerformanceProfiles();
    const cfg = resolveExecutionConfig(settings, profiles);
    return {
      contextLimitTokens: cfg.contextLength,
      reservedOutputTokens: cfg.maxOutputTokens,
    };
  }

  async getSnapshot(profileId: string, isPrivateWindow: boolean): Promise<AssistantSnapshot> {
    const preferences = this.opts.database.getAssistantPreferences(profileId);
    if (!isPrivateWindow && preferences.retentionDays > 0) {
      this.conversations.applyRetentionPolicy(profileId, preferences.retentionDays);
    }

    const convList = this.conversations.store.listConversations(profileId, isPrivateWindow);
    let activeConversationId = this.conversations.getActiveConversationId(profileId, isPrivateWindow);
    if (activeConversationId && !convList.some((c) => c.id === activeConversationId)) {
      activeConversationId = convList[0]?.id ?? null;
      this.conversations.setActiveConversationId(profileId, isPrivateWindow, activeConversationId);
    }
    if (!activeConversationId && convList.length > 0) {
      activeConversationId = convList[0]!.id;
      this.conversations.setActiveConversationId(profileId, isPrivateWindow, activeConversationId);
    }

    const messages = activeConversationId
      ? this.conversations.store.listMessages(profileId, activeConversationId, isPrivateWindow)
      : [];

    let attachedSources: ContextSourceRecord[] = activeConversationId
      ? this.conversations.store.listSources(profileId, activeConversationId, isPrivateWindow)
      : [];

    if (activeConversationId && attachedSources.length > 0) {
      attachedSources = checkAndRefreshStaleness({
        sources: attachedSources,
        profileId,
        isPrivateWindow,
        liveTabs: this.opts.liveTabs,
      });
      for (const s of attachedSources) {
        this.conversations.store.upsertSource(profileId, activeConversationId, s, isPrivateWindow);
      }
    }

    const limits = this.getExecutionLimits(profileId);
    const budget = planConversationBudget({
      history: messages,
      sources: attachedSources,
      currentPrompt: '',
      contextLimitTokens: limits.contextLimitTokens,
      reservedOutputTokens: limits.reservedOutputTokens,
    });

    const { recommendations } = await this.getRecommendationsAndSelectedModel(profileId);
    const activeStream = this.streams.getActiveForProfile(profileId);

    return {
      profileId,
      isPrivateWindow,
      preferences,
      conversations: convList,
      activeConversationId,
      messages,
      attachedSources,
      budgetSummary: budget.budgetSummary,
      recommendations,
      activeRequestId: activeStream?.requestId ?? null,
    };
  }

  async emitSnapshot(profileId: string, isPrivateWindow: boolean): Promise<AssistantSnapshot> {
    const snap = await this.getSnapshot(profileId, isPrivateWindow);
    this.opts.onSnapshotChanged(profileId, isPrivateWindow, snap);
    return snap;
  }

  async updatePreferences(
    profileId: string,
    isPrivateWindow: boolean,
    patch: Partial<Omit<AssistantPreferences, 'profileId' | 'updatedAt'>>
  ): Promise<AssistantSnapshot> {
    this.opts.database.updateAssistantPreferences(profileId, patch);
    return await this.emitSnapshot(profileId, isPrivateWindow);
  }

  async createConversation(
    profileId: string,
    isPrivateWindow: boolean,
    opts?: { title?: string; isEphemeral?: boolean; taskMode?: ConversationMessageRecord['taskMode'] }
  ): Promise<AssistantSnapshot> {
    const prefs = this.opts.database.getAssistantPreferences(profileId);
    this.conversations.createConversation(profileId, isPrivateWindow, {
      title: opts?.title,
      isEphemeral: isPrivateWindow ? true : (opts?.isEphemeral ?? prefs.ephemeralByDefault),
      taskMode: opts?.taskMode,
      languagePref: prefs.defaultLanguage,
    });
    return await this.emitSnapshot(profileId, isPrivateWindow);
  }

  async selectConversation(
    profileId: string,
    isPrivateWindow: boolean,
    conversationId: string
  ): Promise<AssistantSnapshot> {
    this.conversations.selectConversation(profileId, isPrivateWindow, conversationId);
    return await this.emitSnapshot(profileId, isPrivateWindow);
  }

  async renameConversation(
    profileId: string,
    isPrivateWindow: boolean,
    conversationId: string,
    title: string
  ): Promise<AssistantSnapshot> {
    const ok = this.conversations.store.renameConversation(
      profileId,
      conversationId,
      title,
      isPrivateWindow
    );
    if (!ok) {
      throw new AssistantError('CONVERSATION_NOT_FOUND', 'Conversation not found.');
    }
    return await this.emitSnapshot(profileId, isPrivateWindow);
  }

  async deleteConversation(
    profileId: string,
    isPrivateWindow: boolean,
    conversationId: string
  ): Promise<AssistantSnapshot> {
    this.conversations.store.deleteConversation(profileId, conversationId, isPrivateWindow);
    if (
      this.conversations.getActiveConversationId(profileId, isPrivateWindow) === conversationId
    ) {
      this.conversations.setActiveConversationId(profileId, isPrivateWindow, null);
    }
    return await this.emitSnapshot(profileId, isPrivateWindow);
  }

  async clearConversations(profileId: string, isPrivateWindow: boolean): Promise<AssistantSnapshot> {
    await this.stopProfileStreams(profileId);
    this.conversations.store.clearAllForProfile(profileId, isPrivateWindow);
    this.conversations.setActiveConversationId(profileId, isPrivateWindow, null);
    return await this.emitSnapshot(profileId, isPrivateWindow);
  }

  exportConversation(
    profileId: string,
    isPrivateWindow: boolean,
    conversationId: string
  ): { filename: string; markdown: string } {
    return this.conversations.exportConversationMarkdown(profileId, isPrivateWindow, conversationId);
  }

  async attachTabs(
    profileId: string,
    isPrivateWindow: boolean,
    input: { conversationId?: string; tabIds: string[]; sourceType?: ContextSourceType }
  ): Promise<{ snapshot: AssistantSnapshot; result: AttachTabsResult }> {
    const prefs = this.opts.database.getAssistantPreferences(profileId);
    const conv = input.conversationId
      ? this.conversations.selectConversation(profileId, isPrivateWindow, input.conversationId)
      : this.conversations.ensureActiveConversation(profileId, isPrivateWindow, {
          isEphemeral: isPrivateWindow ? true : prefs.ephemeralByDefault,
          languagePref: prefs.defaultLanguage,
        });

    const existing = this.conversations.store.listSources(profileId, conv.id, isPrivateWindow);
    const { built, skipped } = await extractAndBuildSourcesFromTabs({
      profileId,
      isPrivateWindow,
      tabIds: input.tabIds,
      existingSources: existing,
      sourceType: input.sourceType,
      liveTabs: this.opts.liveTabs,
    });

    for (const src of built) {
      this.conversations.store.upsertSource(profileId, conv.id, src, isPrivateWindow);
    }

    const snapshot = await this.emitSnapshot(profileId, isPrivateWindow);
    return {
      snapshot,
      result: {
        conversationId: conv.id,
        attachedIds: built.map((b) => b.id),
        skippedPrivateOrForbidden: skipped,
      },
    };
  }

  async removeSource(
    profileId: string,
    isPrivateWindow: boolean,
    sourceId: string
  ): Promise<AssistantSnapshot> {
    const convId = this.conversations.getActiveConversationId(profileId, isPrivateWindow);
    if (!convId) {
      throw new AssistantError('CONVERSATION_NOT_FOUND', 'No active conversation.');
    }
    this.conversations.store.deleteSource(profileId, convId, sourceId, isPrivateWindow);
    return await this.emitSnapshot(profileId, isPrivateWindow);
  }

  async clearSources(profileId: string, isPrivateWindow: boolean): Promise<AssistantSnapshot> {
    const convId = this.conversations.getActiveConversationId(profileId, isPrivateWindow);
    if (convId) {
      this.conversations.store.clearSources(profileId, convId, isPrivateWindow);
    }
    return await this.emitSnapshot(profileId, isPrivateWindow);
  }

  async refreshStaleSources(
    profileId: string,
    isPrivateWindow: boolean
  ): Promise<AssistantSnapshot> {
    const convId = this.conversations.getActiveConversationId(profileId, isPrivateWindow);
    if (!convId) return await this.emitSnapshot(profileId, isPrivateWindow);

    const existing = this.conversations.store.listSources(profileId, convId, isPrivateWindow);
    const checked = checkAndRefreshStaleness({
      sources: existing,
      profileId,
      isPrivateWindow,
      liveTabs: this.opts.liveTabs,
    });

    const refreshedTabIds = checked
      .filter((s) => s.stale && s.tabId && s.sourceType !== 'selection' && s.sourceType !== 'user_text')
      .map((s) => s.tabId!);

    for (const s of checked) {
      if (s.stale && s.tabId && refreshedTabIds.includes(s.tabId)) {
        this.conversations.store.deleteSource(profileId, convId, s.id, isPrivateWindow);
      } else {
        this.conversations.store.upsertSource(profileId, convId, s, isPrivateWindow);
      }
    }

    if (refreshedTabIds.length > 0) {
      const remaining = this.conversations.store.listSources(profileId, convId, isPrivateWindow);
      const { built } = await extractAndBuildSourcesFromTabs({
        profileId,
        isPrivateWindow,
        tabIds: refreshedTabIds,
        existingSources: remaining,
        liveTabs: this.opts.liveTabs,
      });
      for (const b of built) {
        this.conversations.store.upsertSource(profileId, convId, b, isPrivateWindow);
      }
    }

    return await this.emitSnapshot(profileId, isPrivateWindow);
  }

  async sendMessage(
    profileId: string,
    isPrivateWindow: boolean,
    input: AssistantSendOptions
  ): Promise<ConversationMessageRecord> {
    const aiSettings = this.opts.database.getAiRuntimeSettings(profileId);
    if (!aiSettings.aiEnabled) {
      throw new AssistantError(
        'AI_DISABLED',
        'Local AI is turned off. Open Verb Pulse to enable local inference or select a model.'
      );
    }

    const { selected } = await this.getRecommendationsAndSelectedModel(profileId);
    if (!selected) {
      throw new AssistantError(
        'NO_MODEL_AVAILABLE',
        'No local model is installed or available. Open Verb Pulse to download a model or start Ollama.'
      );
    }

    const prefs = this.opts.database.getAssistantPreferences(profileId);
    const conv = input.conversationId
      ? this.conversations.selectConversation(profileId, isPrivateWindow, input.conversationId)
      : this.conversations.ensureActiveConversation(profileId, isPrivateWindow, {
          title: input.prompt.slice(0, 60),
          isEphemeral: isPrivateWindow ? true : prefs.ephemeralByDefault,
          taskMode: input.taskMode,
          languagePref: input.targetLanguage ?? prefs.defaultLanguage,
        });

    if (input.editMessageId) {
      const msgs = this.conversations.store.listMessages(profileId, conv.id, isPrivateWindow);
      const target = msgs.find((m) => m.id === input.editMessageId);
      if (target) {
        this.conversations.store.deleteMessagesFrom(
          profileId,
          conv.id,
          target.createdAt,
          isPrivateWindow
        );
      }
    }

    const existingMsgs = this.conversations.store.listMessages(profileId, conv.id, isPrivateWindow);
    if (existingMsgs.length === 0 && (conv.title === 'New Chat' || conv.title === 'New Conversation')) {
      this.conversations.store.renameConversation(
        profileId,
        conv.id,
        input.prompt.slice(0, 60),
        isPrivateWindow
      );
    }

    const userMsg = this.conversations.createUserMessage({
      conversationId: conv.id,
      profileId,
      content: input.prompt,
      taskMode: input.taskMode,
    });
    this.conversations.store.upsertMessage(profileId, conv.id, userMsg, isPrivateWindow);

    const attachedSources = checkAndRefreshStaleness({
      sources: this.conversations.store.listSources(profileId, conv.id, isPrivateWindow),
      profileId,
      isPrivateWindow,
      liveTabs: this.opts.liveTabs,
    });
    const limits = this.getExecutionLimits(profileId);
    const plan = planConversationBudget({
      history: existingMsgs,
      sources: attachedSources,
      currentPrompt: input.prompt,
      contextLimitTokens: limits.contextLimitTokens,
      reservedOutputTokens: limits.reservedOutputTokens,
    });

    const builtPrompt = buildAssistantPrompt({
      taskMode: input.taskMode,
      prompt: input.prompt,
      history: plan.historyTail,
      sources: plan.budgetedSources,
      targetLanguage: input.targetLanguage ?? prefs.defaultLanguage,
      explainDepth: input.explainDepth ?? prefs.explainDepth,
      summaryLength: input.summaryLength ?? prefs.summaryLength,
      writeTone: input.writeTone ?? prefs.writeTone,
      studyKind: input.studyKind,
      writeKind: input.writeKind,
      compareCriteria: input.compareCriteria,
    });

    const assistantMsg = this.conversations.createAssistantPlaceholder({
      conversationId: conv.id,
      profileId,
      taskMode: input.taskMode,
      modelId: selected.modelId,
      provider: selected.provider,
    });
    this.conversations.store.upsertMessage(profileId, conv.id, assistantMsg, isPrivateWindow);

    const requestId = `intel-${crypto.randomUUID().slice(0, 10)}`;
    this.streams.register({
      requestId,
      profileId,
      conversationId: conv.id,
      messageId: assistantMsg.id,
      cancelled: false,
      accumulated: '',
    });

    try {
      input.onRequestStarted?.({
        requestId,
        conversationId: conv.id,
        messageId: assistantMsg.id,
      });
    } catch {
      // Optional observer hook must never break the assistant request.
    }

    await this.emitSnapshot(profileId, isPrivateWindow);

    try {
      const result = await this.opts.aiRuntime.streamGenerate({
        providerId: selected.provider,
        modelId: selected.modelId,
        requestId,
        messages: builtPrompt.messages,
        onToken: (ev) => {
          const updated = this.streams.appendDelta(requestId, ev.delta);
          if (!updated) return;
          this.opts.onStreamEvent({
            requestId,
            conversationId: conv.id,
            messageId: assistantMsg.id,
            profileId,
            phase: 'delta',
            delta: ev.delta,
          });
        },
      });

      const streamState = this.streams.complete(requestId);
      const rawText = result.text || streamState?.accumulated || '';
      const evalRes = evaluateAssistantOutput(rawText, plan.budgetedSources);

      const finalNoteParts = [
        plan.truncationNotice,
        builtPrompt.injectionSignals.length > 0
          ? `Untrusted webpage prompt-injection patterns neutralized (${builtPrompt.injectionSignals.length} signal(s)).`
          : null,
        evalRes.groundingNote,
      ].filter(Boolean);

      const completedMsg: ConversationMessageRecord = {
        ...assistantMsg,
        content: evalRes.sanitizedText,
        status: result.stats.cancelled ? 'interrupted' : 'completed',
        citations: evalRes.citations,
        groundingNote: finalNoteParts.length > 0 ? finalNoteParts.join(' ') : null,
        stats: result.stats,
        error: null,
      };
      this.conversations.store.upsertMessage(profileId, conv.id, completedMsg, isPrivateWindow);

      this.opts.onStreamEvent({
        requestId,
        conversationId: conv.id,
        messageId: assistantMsg.id,
        profileId,
        phase: result.stats.cancelled ? 'cancelled' : 'done',
        message: completedMsg,
      });
      await this.emitSnapshot(profileId, isPrivateWindow);
      return completedMsg;
    } catch (err) {
      const streamState = this.streams.complete(requestId);
      const messageText = err instanceof Error ? err.message : String(err);
      const wasCancelled =
        Boolean(streamState?.cancelled) ||
        messageText.toLowerCase().includes('cancel');

      const partialEval = evaluateAssistantOutput(
        streamState?.accumulated ?? '',
        plan.budgetedSources
      );

      const failedMsg: ConversationMessageRecord = {
        ...assistantMsg,
        content: partialEval.sanitizedText,
        status: wasCancelled ? 'interrupted' : 'error',
        citations: partialEval.citations,
        groundingNote: wasCancelled
          ? 'Generation stopped by user.'
          : partialEval.groundingNote,
        error: wasCancelled ? null : messageText,
      };
      this.conversations.store.upsertMessage(profileId, conv.id, failedMsg, isPrivateWindow);

      this.opts.onStreamEvent({
        requestId,
        conversationId: conv.id,
        messageId: assistantMsg.id,
        profileId,
        phase: wasCancelled ? 'cancelled' : 'error',
        message: failedMsg,
        error: wasCancelled ? undefined : messageText,
      });
      await this.emitSnapshot(profileId, isPrivateWindow);
      return failedMsg;
    }
  }

  async stopRequest(
    profileId: string,
    isPrivateWindow: boolean,
    requestId?: string
  ): Promise<AssistantSnapshot> {
    if (requestId) {
      this.streams.markCancelled(requestId);
      await this.opts.aiRuntime.cancelRequest(requestId).catch(() => {});
    } else {
      const ids = this.streams.cancelAllForProfile(profileId);
      for (const id of ids) {
        await this.opts.aiRuntime.cancelRequest(id).catch(() => {});
      }
    }
    return await this.emitSnapshot(profileId, isPrivateWindow);
  }

  async stopProfileStreams(profileId: string): Promise<void> {
    const ids = this.streams.cancelAllForProfile(profileId);
    for (const id of ids) {
      await this.opts.aiRuntime.cancelRequest(id).catch(() => {});
    }
  }

  async regenerateLastResponse(
    profileId: string,
    isPrivateWindow: boolean,
    conversationId: string
  ): Promise<ConversationMessageRecord> {
    const msgs = this.conversations.store.listMessages(profileId, conversationId, isPrivateWindow);
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
    if (!lastUser) {
      throw new AssistantError('INVALID_INPUT', 'No user prompt found to regenerate.');
    }
    return await this.sendMessage(profileId, isPrivateWindow, {
      conversationId,
      prompt: lastUser.content,
      taskMode: lastUser.taskMode,
      editMessageId: lastUser.id,
    });
  }

  async invokeLens(
    profileId: string,
    isPrivateWindow: boolean,
    input: {
      action: Exclude<VerbLensAction, 'copy'>;
      selectedText: string;
      tabId: string | null;
      targetLanguage?: AssistantLanguage;
    }
  ): Promise<ConversationMessageRecord> {
    const prefs = this.opts.database.getAssistantPreferences(profileId);
    const conv = this.conversations.createConversation(profileId, isPrivateWindow, {
      title: `Lens: ${input.selectedText.slice(0, 42)}`,
      isEphemeral: isPrivateWindow ? true : prefs.ephemeralByDefault,
      languagePref: input.targetLanguage ?? prefs.defaultLanguage,
    });

    const source = buildSelectionSource({
      profileId,
      isPrivateWindow,
      tabId: input.tabId,
      selectedText: input.selectedText,
      existingCount: 0,
      liveTabs: this.opts.liveTabs,
    });
    this.conversations.store.upsertSource(profileId, conv.id, source, isPrivateWindow);

    const actionToPrompt: Record<
      Exclude<VerbLensAction, 'copy'>,
      {
        mode: AssistantSendOptions['taskMode'];
        explainDepth?: AssistantSendOptions['explainDepth'];
        studyKind?: AssistantSendOptions['studyKind'];
        prompt: string;
      }
    > = {
      explain: {
        mode: 'explain',
        explainDepth: prefs.explainDepth,
        prompt: 'Explain the attached selection [Source 1] clearly.',
      },
      simplify: {
        mode: 'explain',
        explainDepth: 'simple',
        prompt: 'Simplify [Source 1] into easy, plain language for a beginner.',
      },
      summarize: {
        mode: 'summarize',
        prompt: 'Summarize the key points in [Source 1].',
      },
      translate: {
        mode: 'translate',
        prompt: `Translate [Source 1] accurately into ${input.targetLanguage ?? prefs.defaultLanguage}.`,
      },
      define: {
        mode: 'explain',
        explainDepth: 'technical',
        prompt: 'Define the key technical terms in [Source 1] accurately.',
      },
      notes: {
        mode: 'study',
        studyKind: 'notes',
        prompt: 'Create structured study notes from [Source 1].',
      },
      questions: {
        mode: 'study',
        studyKind: 'quiz',
        prompt: 'Generate revision questions with answers based strictly on [Source 1].',
      },
      ask: {
        mode: 'chat',
        prompt: 'What are the most important things to know about [Source 1]?',
      },
    };

    const mapped = actionToPrompt[input.action];
    return await this.sendMessage(profileId, isPrivateWindow, {
      conversationId: conv.id,
      prompt: mapped.prompt,
      taskMode: mapped.mode,
      explainDepth: mapped.explainDepth,
      targetLanguage: input.targetLanguage,
      studyKind: mapped.studyKind,
    });
  }

  clearPrivateWindowMemory(profileId?: string): void {
    this.conversations.store.clearEphemeralPrivateSessions(profileId);
  }
}
