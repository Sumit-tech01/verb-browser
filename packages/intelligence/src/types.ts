import type { AiRuntimeManager } from '@verb/ai-runtime';
import type { VerbDatabase } from '@verb/database';
import type {
  AssistantLanguage,
  AssistantSnapshot,
  AssistantStreamEvent,
  ContextSourceType,
  ExplainDepth,
  IntelligenceTaskMode,
  SummaryLength,
  WriteTone,
} from '@verb/shared-types';

export interface LiveTabContextProvider {
  listLiveTabs: (profileId: string, includePrivate?: boolean) => Array<{
    id: string;
    profileId: string;
    isPrivate: boolean;
    navigationEpoch: number;
    url: string;
    title: string;
  }>;
  extractPageSnapshot: (tabId: string) => Promise<{
    title: string;
    url: string;
    excerpt: string;
    headings: string[];
    links: Array<{ text: string; url: string }>;
    selection: string;
  } | null>;
  extractSelectionText: (tabId: string) => Promise<string>;
}

export interface AssistantSendOptions {
  conversationId?: string;
  prompt: string;
  taskMode: IntelligenceTaskMode;
  explainDepth?: ExplainDepth;
  summaryLength?: SummaryLength;
  targetLanguage?: AssistantLanguage;
  writeTone?: WriteTone;
  studyKind?: 'notes' | 'quiz' | 'flashcards';
  writeKind?: 'email' | 'message' | 'note' | 'cover_letter' | 'summary' | 'report' | 'rewrite';
  compareCriteria?: string;
  editMessageId?: string;
  /** Optional local hook used by Verb Voice to bind streamed deltas to its active turn. */
  onRequestStarted?: (info: {
    requestId: string;
    conversationId: string;
    messageId: string;
  }) => void;
}

export interface AssistantServiceOptions {
  database: VerbDatabase;
  aiRuntime: AiRuntimeManager;
  liveTabs: LiveTabContextProvider;
  onStreamEvent: (event: AssistantStreamEvent) => void;
  onSnapshotChanged: (profileId: string, isPrivateWindow: boolean, snapshot: AssistantSnapshot) => void;
}

export interface AttachTabsResult {
  conversationId: string;
  attachedIds: string[];
  skippedPrivateOrForbidden: number;
}

export type PreferredSourceKind = ContextSourceType;
