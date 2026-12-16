import { create } from 'zustand';
import type { BrowserWindowState } from '@verb/shared-types';

interface BrowserUiStore {
  browserState: BrowserWindowState | null;
  commandPaletteOpen: boolean;
  settingsOpen: boolean;
  intentFeedback: { kind: string; message: string } | null;
  setBrowserState: (state: BrowserWindowState) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setIntentFeedback: (fb: { kind: string; message: string } | null) => void;
}

export const useBrowserStore = create<BrowserUiStore>((set) => ({
  browserState: null,
  commandPaletteOpen: false,
  settingsOpen: false,
  intentFeedback: null,
  setBrowserState: (browserState) => set({ browserState }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setIntentFeedback: (intentFeedback) => set({ intentFeedback }),
}));
