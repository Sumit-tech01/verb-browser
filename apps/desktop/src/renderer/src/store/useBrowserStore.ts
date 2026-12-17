import { create } from 'zustand';
import type {
  ActivePanelId,
  AgentSnapshot,
  AssistantSnapshot,
  BrowserWindowState,
  VerbPulseSnapshot,
} from '@verb/shared-types';

interface BrowserUiStore {
  browserState: BrowserWindowState | null;
  pulseSnapshot: VerbPulseSnapshot | null;
  assistantSnapshot: AssistantSnapshot | null;
  autopilotSnapshot: AgentSnapshot | null;
  streamingTextByMessageId: Record<string, string>;
  sidebarOpen: boolean;
  sidebarMode: 'intelligence' | 'autopilot';
  sidebarWidth: number;
  commandPaletteOpen: boolean;
  activePanel: ActivePanelId;
  intentFeedback: { kind: string; message: string } | null;
  setBrowserState: (state: BrowserWindowState) => void;
  setPulseSnapshot: (snap: VerbPulseSnapshot) => void;
  setAssistantSnapshot: (snap: AssistantSnapshot) => void;
  setAutopilotSnapshot: (snap: AgentSnapshot) => void;
  appendStreamDelta: (messageId: string, delta: string) => void;
  clearStreamDelta: (messageId: string) => void;
  setSidebarOpen: (open: boolean, mode?: 'intelligence' | 'autopilot') => void;
  setSidebarMode: (mode: 'intelligence' | 'autopilot') => void;
  toggleSidebar: (mode?: 'intelligence' | 'autopilot') => void;
  setSidebarWidth: (width: number) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setActivePanel: (panel: ActivePanelId) => void;
  setIntentFeedback: (fb: { kind: string; message: string } | null) => void;
}

export const useBrowserStore = create<BrowserUiStore>((set) => ({
  browserState: null,
  pulseSnapshot: null,
  assistantSnapshot: null,
  autopilotSnapshot: null,
  streamingTextByMessageId: {},
  sidebarOpen: false,
  sidebarMode: 'intelligence',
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
  setAutopilotSnapshot: (autopilotSnapshot) => set({ autopilotSnapshot }),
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
  setSidebarOpen: (sidebarOpen, mode) =>
    set((prev) => ({
      sidebarOpen,
      sidebarMode: mode ?? prev.sidebarMode,
    })),
  setSidebarMode: (sidebarMode) => set({ sidebarMode }),
  toggleSidebar: (mode) =>
    set((prev) => {
      const targetMode = mode ?? prev.sidebarMode;
      if (prev.sidebarOpen && prev.sidebarMode !== targetMode) {
        return { sidebarOpen: true, sidebarMode: targetMode };
      }
      return { sidebarOpen: !prev.sidebarOpen, sidebarMode: targetMode };
    }),
  setSidebarWidth: (width) =>
    set({ sidebarWidth: Math.max(280, Math.min(620, Math.round(width))) }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setActivePanel: (activePanel) => set({ activePanel }),
  setIntentFeedback: (intentFeedback) => set({ intentFeedback }),
}));
