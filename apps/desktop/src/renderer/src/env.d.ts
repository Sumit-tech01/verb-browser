import type { VerbBrowserAPI } from '../../preload/index.js';

declare global {
  interface Window {
    verbBrowser: VerbBrowserAPI;
  }
}

export {};
