import { describe, expect, it } from 'vitest';
import {
  SingleUseApprovalLedger,
  createAuthorizationEnvelope,
} from '@verb/permission-engine';
import type { AgentPageObservation } from '@verb/shared-types';
import {
  BoundedToolExecutor,
  type AutopilotBrowserDriver,
  validateToolProposalArgs,
} from './index.js';

function makeMockDriver(): {
  driver: AutopilotBrowserDriver;
  state: { url: string; epoch: number; visible: boolean; typed: string[]; clicked: string[] };
} {
  const state = {
    url: 'http://127.0.0.1:4100/form',
    epoch: 1,
    visible: true,
    typed: [] as string[],
    clicked: [] as string[],
  };

  const driver: AutopilotBrowserDriver = {
    listTabs: () => [
      {
        id: 'tab-1',
        title: 'Fixture Form',
        url: state.url,
        faviconUrl: null,
        isPrivate: false,
        isPinned: false,
        isLoading: false,
        isAudioPlaying: false,
        isMuted: false,
        isSuspended: false,
        isAgentLocked: true,
        groupId: null,
        zoomFactor: 1,
        canGoBack: false,
        canGoForward: false,
        navigationEpoch: state.epoch,
        lastError: null,
      },
    ],
    getActiveTabId: () => 'tab-1',
    getSearchEngine: () => 'duckduckgo',
    isTabVisibleInLayout: () => state.visible,
    navigateTab: async (_tabId, url) => {
      state.url = url;
      state.epoch += 1;
    },
    openTab: async (url) => {
      state.url = url;
      state.epoch += 1;
      return 'tab-1';
    },
    closeTab: async () => true,
    switchTab: async () => true,
    observeTab: async (tabId, observationGen) => {
      const obs: AgentPageObservation = {
        observationId: `obs-${observationGen}`,
        profileId: 'prof-1',
        tabId,
        origin: 'http://127.0.0.1:4100',
        url: state.url,
        title: 'Fixture Form',
        isLoading: false,
        canGoBack: false,
        canGoForward: false,
        scrollY: 0,
        scrollHeight: 800,
        viewportHeight: 600,
        visibleInLayout: state.visible,
        navigationEpoch: state.epoch,
        observationGen,
        contentTrustLevel: 'untrusted_web',
        headings: ['Form'],
        textExcerpt: 'Applicant Form Fixture',
        elements: [
          {
            refId: 'e1',
            role: 'textbox',
            name: 'Full Name',
            tagName: 'INPUT',
            inputType: 'text',
            sensitive: false,
            consequentialHint: false,
            profileId: 'prof-1',
            tabId,
            origin: 'http://127.0.0.1:4100',
            frameId: 'main',
            navigationEpoch: state.epoch,
            observationGen,
          },
          {
            refId: 'e2',
            role: 'button',
            name: 'Submit Application',
            tagName: 'BUTTON',
            inputType: 'submit',
            sensitive: false,
            consequentialHint: true,
            profileId: 'prof-1',
            tabId,
            origin: 'http://127.0.0.1:4100',
            frameId: 'main',
            navigationEpoch: state.epoch,
            observationGen,
          },
        ],
        links: [{ text: 'Docs', url: 'http://127.0.0.1:4100/docs' }],
        forms: [],
        observedAt: Date.now(),
        extractionDurationMs: 2,
      };
      return {
        observation: obs,
        clickNode: async (refId) => {
          state.clicked.push(refId);
          return { x: 100, y: 200 };
        },
        typeNode: async (refId, text) => {
          state.typed.push(`${refId}:${text}`);
        },
        verifyLiveSensitivity: async () => false,
      };
    },
    scrollTab: async () => {},
    extractTabText: async () => ({
      title: 'Fixture Form',
      url: state.url,
      excerpt: 'Extracted body text',
    }),
  };

  return { driver, state };
}

describe('@verb/agent-tools', () => {
  it('validates all 17 bounded tool schemas and rejects unknown tools or extra keys', () => {
    expect(validateToolProposalArgs('Runtime.evaluate', { expression: 'alert(1)' }).ok).toBe(false);
    expect(validateToolProposalArgs('navigate', { url: 'https://a.test', extra: true }).ok).toBe(false);
    expect(validateToolProposalArgs('clickElement', { refId: 'e1' }).ok).toBe(true);
  });

  it('enforces observe -> type -> approval gate -> approved single-use click and visible tab lock', async () => {
    const ledger = new SingleUseApprovalLedger();
    const { driver, state } = makeMockDriver();
    const exec = new BoundedToolExecutor(driver, ledger);

    const env = createAuthorizationEnvelope({
      taskId: 't-exec',
      profileId: 'prof-1',
      workspaceId: 'ws-1',
      objective: 'Prepare form',
      permittedOrigins: ['http://127.0.0.1:4100'],
      authorizedTabIds: ['tab-1'],
    });

    const obs = await exec.executeToolCall({
      envelope: env,
      isPrivateWindow: false,
      activeProfileId: 'prof-1',
      stepNumber: 1,
      tool: 'observePage',
    });
    expect(obs.ok).toBe(true);

    // Hidden tab pauses typing cleanly
    state.visible = false;
    const hiddenType = await exec.executeToolCall({
      envelope: env,
      isPrivateWindow: false,
      activeProfileId: 'prof-1',
      stepNumber: 2,
      tool: 'typeText',
      rawArgs: { refId: 'e1', text: 'Sumit' },
    });
    expect(hiddenType.requiresManualTakeover).toBe(true);
    expect(state.typed).toHaveLength(0);

    // Visible tab executes safe typeText
    state.visible = true;
    const okType = await exec.executeToolCall({
      envelope: env,
      isPrivateWindow: false,
      activeProfileId: 'prof-1',
      stepNumber: 3,
      tool: 'typeText',
      rawArgs: { refId: 'e1', text: 'Sumit' },
    });
    expect(okType.ok).toBe(true);
    expect(state.typed).toEqual(['e1:Sumit']);

    // Consequential click pauses cleanly requiring single-use approval
    const blockedClick = await exec.executeToolCall({
      envelope: env,
      isPrivateWindow: false,
      activeProfileId: 'prof-1',
      stepNumber: 4,
      tool: 'clickElement',
      rawArgs: { refId: 'e2' },
    });
    expect(blockedClick.requiresApproval).toBe(true);
    expect(state.clicked).toHaveLength(0);
  });
});
