import { create } from 'zustand';
import type { ActivePanelId, BrowserWindowState } from '@verb/shared-types';

interface BrowserUiStore {
  browserState: BrowserWindowState | null;
  commandPaletteOpen: boolean;
  activePanel: ActivePanelId;
  intentFeedback: { kind: string; message: string } | null;
  setBrowserState: (state: BrowserWindowState) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setActivePanel: (panel: ActivePanelId) => void;
  setIntentFeedback: (fb: { kind: string; message: string } | null) => void;
}

export const useBrowserStore = create<BrowserUiStore>((set) => ({
  browserState: null,
  commandPaletteOpen: false,
  activePanel: null,
  intentFeedback: null,
  setBrowserState: (browserState) => set({ browserState }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setActivePanel: (activePanel) => set({ activePanel }),
  setIntentFeedback: (intentFeedback) => set({ intentFeedback }),
}));
