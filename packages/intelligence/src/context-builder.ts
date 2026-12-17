import {
  buildBoundedContextSource,
  refreshSourceStaleness,
} from '@verb/context-engine';
import type {
  ContextSourceRecord,
  ContextSourceType,
  TabSnapshot,
} from '@verb/shared-types';
import { AssistantError } from './assistant-errors.js';
import type { LiveTabContextProvider } from './types.js';

function toMinimalTabSnapshots(
  tabs: ReturnType<LiveTabContextProvider['listLiveTabs']>
): TabSnapshot[] {
  return tabs.map((t) => ({
    id: t.id,
    title: t.title,
    url: t.url,
    faviconUrl: null,
    isPrivate: t.isPrivate,
    isPinned: false,
    isLoading: false,
    isAudioPlaying: false,
    isMuted: false,
    isSuspended: false,
    groupId: null,
    zoomFactor: 1,
    canGoBack: false,
    canGoForward: false,
    navigationEpoch: t.navigationEpoch,
    lastError: null,
  }));
}

export async function extractAndBuildSourcesFromTabs(input: {
  profileId: string;
  isPrivateWindow: boolean;
  tabIds: string[];
  existingSources: ContextSourceRecord[];
  sourceType?: ContextSourceType;
  liveTabs: LiveTabContextProvider;
}): Promise<{ built: ContextSourceRecord[]; skipped: number }> {
  const availableTabs = input.liveTabs.listLiveTabs(input.profileId, input.isPrivateWindow);
  const tabMap = new Map(availableTabs.map((t) => [t.id, t]));

  const built: ContextSourceRecord[] = [];
  let skipped = 0;
  let nextIndex = input.existingSources.length + 1;

  for (const tabId of input.tabIds) {
    const tab = tabMap.get(tabId);
    if (!tab) {
      skipped += 1;
      continue;
    }
    // Enforce profile boundary strictly; never allow regular conversations to read private tabs.
    if (tab.profileId !== input.profileId || (tab.isPrivate && !input.isPrivateWindow)) {
      skipped += 1;
      continue;
    }

    const snap = await input.liveTabs.extractPageSnapshot(tabId);
    if (!snap) {
      skipped += 1;
      continue;
    }

    const rawText = snap.excerpt.trim() || snap.selection.trim();
    if (!rawText) {
      skipped += 1;
      continue;
    }

    const chosenType: ContextSourceType =
      input.sourceType ?? (input.tabIds.length > 1 ? 'tab_comparison' : 'webpage');

    const src = buildBoundedContextSource({
      sourceLabel: `Source ${nextIndex}`,
      sourceType: chosenType,
      profileId: input.profileId,
      tabId: tab.id,
      navigationEpoch: tab.navigationEpoch,
      rawUrl: snap.url || tab.url,
      title: snap.title || tab.title,
      rawText,
      metadata: {
        headings: snap.headings,
        links: snap.links,
      },
    });
    nextIndex += 1;
    built.push(src);
  }

  return { built, skipped };
}

export function buildSelectionSource(input: {
  profileId: string;
  isPrivateWindow: boolean;
  tabId: string | null;
  selectedText: string;
  existingCount: number;
  liveTabs: LiveTabContextProvider;
}): ContextSourceRecord {
  const cleanText = input.selectedText.trim();
  if (!cleanText) {
    throw new AssistantError('INVALID_INPUT', 'Selected text cannot be empty.');
  }

  const tabs = input.liveTabs.listLiveTabs(input.profileId, input.isPrivateWindow);
  const tab = input.tabId ? tabs.find((t) => t.id === input.tabId) ?? null : null;
  if (tab && (tab.profileId !== input.profileId || (tab.isPrivate && !input.isPrivateWindow))) {
    throw new AssistantError('CROSS_PROFILE_FORBIDDEN', 'Cannot attach selection from another profile.');
  }

  return buildBoundedContextSource({
    sourceLabel: `Source ${input.existingCount + 1}`,
    sourceType: 'selection',
    profileId: input.profileId,
    tabId: tab?.id ?? null,
    navigationEpoch: tab?.navigationEpoch ?? null,
    rawUrl: tab?.url ?? null,
    title: tab?.title ? `Selection from ${tab.title}` : 'Selected Webpage Text',
    rawText: cleanText,
  });
}

export function checkAndRefreshStaleness(input: {
  sources: ContextSourceRecord[];
  profileId: string;
  isPrivateWindow: boolean;
  liveTabs: LiveTabContextProvider;
}): ContextSourceRecord[] {
  const live = input.liveTabs.listLiveTabs(input.profileId, input.isPrivateWindow);
  const minimal = toMinimalTabSnapshots(live);
  return refreshSourceStaleness(input.sources, input.profileId, minimal);
}
