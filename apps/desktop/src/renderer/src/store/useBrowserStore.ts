import { create } from 'zustand';
import type {
  ActivePanelId,
  AgentSnapshot,
  AssistantSnapshot,
  BrowserWindowState,
  VerbPulseSnapshot,
  VoiceEvent,
  VoiceSnapshot,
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
  voiceSnapshot: VoiceSnapshot | null;
  voiceLevel: number;
  voicePlaying: boolean;
  voiceError: string | null;
  voiceAutopilotStatus: string | null;
  voiceAudioFallback: string | null;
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
  setVoiceSnapshot: (snap: VoiceSnapshot) => void;
  applyVoiceEvent: (event: VoiceEvent) => void;
  setVoicePlaying: (playing: boolean) => void;
  setVoiceAudioFallback: (reason: string | null) => void;
  setVoiceError: (message: string | null) => void;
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
  voiceSnapshot: null,
  voiceLevel: 0,
  voicePlaying: false,
  voiceError: null,
  voiceAutopilotStatus: null,
  voiceAudioFallback: null,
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
  setVoiceSnapshot: (voiceSnapshot) =>
    set({
      voiceSnapshot,
      voiceError: voiceSnapshot.error,
    }),
  applyVoiceEvent: (event) =>
    set((prev) => {
      const current = prev.voiceSnapshot;
      if (event.type === 'snapshot') {
        return { voiceSnapshot: event.snapshot, voiceError: event.snapshot.error };
      }
      if (event.type === 'level') {
        return { voiceLevel: event.rms };
      }
      if (event.type === 'speech-stop') {
        return { voicePlaying: false, voiceLevel: 0 };
      }
      if (event.type === 'speech-chunk') {
        return {
          voicePlaying: Boolean(event.audioBase64 && !event.isLast),
          voiceAudioFallback: event.textOnlyFallbackReason ?? prev.voiceAudioFallback,
        };
      }
      if (event.type === 'autopilot-status') {
        return { voiceAutopilotStatus: event.text };
      }
      if (event.type === 'error') {
        return {
          voiceError: event.message,
          voiceSnapshot: current ? { ...current, error: event.message } : current,
        };
      }
      if (!current) return {};
      if (event.type === 'state') {
        return {
          voiceSnapshot: {
            ...current,
            sessionId: event.sessionId,
            mode: event.mode,
            state: event.state,
            isListening: event.state === 'listening',
            isSpeaking: event.state === 'speaking',
            error: event.error ?? current.error,
          },
          voiceLevel: event.state === 'ended' || event.state === 'idle' ? 0 : prev.voiceLevel,
        };
      }
      if (event.type === 'transcript') {
        return {
          voiceSnapshot: {
            ...current,
            partialTranscript: event.isFinal ? '' : event.text,
            finalTranscript: event.isFinal ? event.text : current.finalTranscript,
          },
        };
      }
      if (event.type === 'assistant-text') {
        return {
          voiceSnapshot: {
            ...current,
            lastAssistantText: event.text,
            activeRouteKind: event.routeKind ?? current.activeRouteKind,
          },
        };
      }
      return {};
    }),
  setVoicePlaying: (voicePlaying) => set({ voicePlaying }),
  setVoiceAudioFallback: (voiceAudioFallback) => set({ voiceAudioFallback }),
  setVoiceError: (voiceError) => set({ voiceError }),
}));
