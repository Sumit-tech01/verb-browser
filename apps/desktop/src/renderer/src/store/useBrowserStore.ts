import { create } from 'zustand';
import type {
  ActivePanelId,
  AssistantSnapshot,
  BrowserWindowState,
  VerbPulseSnapshot,
} from '@verb/shared-types';

interface BrowserUiStore {
  browserState: BrowserWindowState | null;
  pulseSnapshot: VerbPulseSnapshot | null;
  assistantSnapshot: AssistantSnapshot | null;
  streamingTextByMessageId: Record<string, string>;
  sidebarOpen: boolean;
  sidebarWidth: number;
  commandPaletteOpen: boolean;
  activePanel: ActivePanelId;
  intentFeedback: { kind: string; message: string } | null;
  setBrowserState: (state: BrowserWindowState) => void;
  setPulseSnapshot: (snap: VerbPulseSnapshot) => void;
  setAssistantSnapshot: (snap: AssistantSnapshot) => void;
  appendStreamDelta: (messageId: string, delta: string) => void;
  clearStreamDelta: (messageId: string) => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setActivePanel: (panel: ActivePanelId) => void;
  setIntentFeedback: (fb: { kind: string; message: string } | null) => void;
}

export const useBrowserStore = create<BrowserUiStore>((set) => ({
  browserState: null,
  pulseSnapshot: null,
  assistantSnapshot: null,
  streamingTextByMessageId: {},
  sidebarOpen: false,
  sidebarWidth: 380,
  commandPaletteOpen: false,
  activePanel: null,
  intentFeedback: null,
  setBrowserState: (browserState) => set({ browserState }),
  setPulseSnapshot: (pulseSnapshot) => set({ pulseSnapshot }),
  setAssistantSnapshot: (assistantSnapshot) =>
    set((prev) => ({
      assistantSnapshot,
      sidebarWidth: assistantSnapshot.preferences.sidebarWidth || prev.sidebarWidth,
    })),
  appendStreamDelta: (messageId, delta) =>
    set((prev) => ({
      streamingTextByMessageId: {
        ...prev.streamingTextByMessageId,
        [messageId]: (prev.streamingTextByMessageId[messageId] ?? '') + delta,
      },
    })),
  clearStreamDelta: (messageId) =>
    set((prev) => {
      const next = { ...prev.streamingTextByMessageId };
      delete next[messageId];
      return { streamingTextByMessageId: next };
    }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleSidebar: () => set((prev) => ({ sidebarOpen: !prev.sidebarOpen })),
  setSidebarWidth: (width) =>
    set({ sidebarWidth: Math.max(280, Math.min(620, Math.round(width))) }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setActivePanel: (activePanel) => set({ activePanel }),
  setIntentFeedback: (intentFeedback) => set({ intentFeedback }),
}));
