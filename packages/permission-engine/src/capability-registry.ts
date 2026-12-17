import type { AgentCapabilityId, AgentToolName } from '@verb/shared-types';

export interface CapabilityDescriptor {
  id: AgentCapabilityId;
  label: string;
  risk: 'low' | 'medium' | 'high' | 'critical';
  requiresExplicitApproval: boolean;
}

export const CAPABILITY_DESCRIPTORS: Record<AgentCapabilityId, CapabilityDescriptor> = {
  public_read: {
    id: 'public_read',
    label: 'Public webpage observation & verification',
    risk: 'low',
    requiresExplicitApproval: false,
  },
  account_read: {
    id: 'account_read',
    label: 'Authorized account-page reading',
    risk: 'medium',
    requiresExplicitApproval: false,
  },
  navigation: {
    id: 'navigation',
    label: 'Scoped URL navigation & search',
    risk: 'medium',
    requiresExplicitApproval: false,
  },
  tab_create: {
    id: 'tab_create',
    label: 'Open & close task tabs',
    risk: 'medium',
    requiresExplicitApproval: false,
  },
  tab_switch: {
    id: 'tab_switch',
    label: 'Switch between authorized task tabs',
    risk: 'low',
    requiresExplicitApproval: false,
  },
  page_scroll: {
    id: 'page_scroll',
    label: 'Scroll visible viewport',
    risk: 'low',
    requiresExplicitApproval: false,
  },
  safe_interact: {
    id: 'safe_interact',
    label: 'Non-consequential UI clicks',
    risk: 'medium',
    requiresExplicitApproval: false,
  },
  info_extract: {
    id: 'info_extract',
    label: 'Extract grounded visible text & links',
    risk: 'low',
    requiresExplicitApproval: false,
  },
  form_prep: {
    id: 'form_prep',
    label: 'Prepare non-sensitive form fields',
    risk: 'high',
    requiresExplicitApproval: false,
  },
  downloads: {
    id: 'downloads',
    label: 'Scoped download inspection',
    risk: 'high',
    requiresExplicitApproval: true,
  },
  file_upload: {
    id: 'file_upload',
    label: 'User-selected file upload',
    risk: 'critical',
    requiresExplicitApproval: true,
  },
  external_submit: {
    id: 'external_submit',
    label: 'External submissions, sends & state mutations',
    risk: 'critical',
    requiresExplicitApproval: true,
  },
};

export function resolveToolGranularCapability(
  tool: AgentToolName,
  options?: { isConsequentialClick?: boolean; isAccountContext?: boolean; isFileInput?: boolean }
): AgentCapabilityId {
  switch (tool) {
    case 'observePage':
    case 'waitForCondition':
    case 'verifyCondition':
      return options?.isAccountContext ? 'account_read' : 'public_read';
    case 'listTabs':
    case 'switchTab':
      return 'tab_switch';
    case 'openTab':
    case 'closeTab':
      return 'tab_create';
    case 'navigate':
    case 'search':
      return 'navigation';
    case 'scrollPage':
      return 'page_scroll';
    case 'extractText':
    case 'extractLinks':
      return options?.isAccountContext ? 'account_read' : 'info_extract';
    case 'typeText':
      return 'form_prep';
    case 'clickElement':
      if (options?.isFileInput) return 'file_upload';
      if (options?.isConsequentialClick) return 'external_submit';
      return 'safe_interact';
    case 'requestApproval':
      return 'external_submit';
    case 'finishTask':
    case 'cancelTask':
      return 'public_read';
  }
}

export function checkGranularCapability(input: {
  capabilityId: AgentCapabilityId;
  revokedCapabilities?: Iterable<string>;
  allowedCapabilities?: Iterable<string>;
}): { granted: boolean; reason?: string } {
  if (input.revokedCapabilities) {
    for (const rev of input.revokedCapabilities) {
      if (rev === input.capabilityId) {
        return {
          granted: false,
          reason: `Capability "${input.capabilityId}" was explicitly revoked by user or Verb Sentinel.`,
        };
      }
    }
  }

  if (input.allowedCapabilities) {
    const allowedSet = new Set(input.allowedCapabilities);
    if (!allowedSet.has(input.capabilityId)) {
      return {
        granted: false,
        reason: `Capability "${input.capabilityId}" is not authorized in this task scope.`,
      };
    }
  }

  return { granted: true };
}
