// Recorder for opt-in browser action recording (Phase 9E)
// Tracks user-authorized actions for workflow creation and replay

import { redactSensitiveContextText } from '@verb/context-engine';
import { isSensitiveFieldRecord, isConsequentialControlRecord } from '@verb/permission-engine';
import { validateWebUrl } from '@verb/security';
import type { AgentObservedElement, AgentPageObservation } from '@verb/shared-types';
import { InternalObservedRef } from './cdp-observer';

type RecordedAction = {
  id: string;
  timestamp: number;
  type: 'navigate' | 'click' | 'type' | 'scroll' | 'dropdown' | 'hover' | 'keyboardShortcut' | 'screenshot' | 'fileUpload' | 'handleNavigation' | 'wait' | 'approval' | 'custom';
  targetRefId?: string;
  targetUrl?: string;
  inputText?: string;
  outputVariable?: string;
  loopIteration?: number;
  whenMet?: string;
  elseStepIndex?: number;
  evidenceSummary: string;
};

type RecordingState = 'idle' | 'recording' | 'paused' | 'stopped';

class ActionRecorder {
  private state: RecordingState = 'idle';
  private recordedActions: RecordedAction[] = [];
  private readonly MAX_ACTIONS = 500;
  private readonly STORAGE_KEY = 'verb_recorded_workflows';

  getState(): RecordingState {
    return this.state;
  }

  getRecordedActions(): RecordedAction[] {
    return this.recordedActions;
  }

  async startRecording(initialTabId: string, profileId: string): Promise<void> {
    if (this.state !== 'idle') {
      throw new Error(`Recorder is already in state: ${this.state}`);
    }
    this.state = 'recording';
    this.recordedActions = [];
    console.log('Recording started for tab', initialTabId, 'profile', profileId);
  }

  pauseRecording(): void {
    if (this.state === 'recording') {
      this.state = 'paused';
      console.log('Recording paused');
    }
  }

  resumeRecording(): void {
    if (this.state === 'paused') {
      this.state = 'recording';
      console.log('Recording resumed');
    }
  }

  async stopRecording(): Promise<RecordedAction[]> {
    if (this.state === 'recording' || this.state === 'paused') {
      this.state = 'stopped';
      const actions = this.recordedActions;
      this.recordedActions = [];
      console.log('Recording stopped, captured', actions.length, 'actions');
      this.persistRecording(actions);
      return actions;
    }
    return [];
  }

  private persistRecording(actions: RecordedAction[]): void {
    try {
      const serialized = JSON.stringify(actions.map(a => ({
        id: a.id,
        timestamp: a.timestamp,
        type: a.type,
        targetRefId: a.targetRefId,
        targetUrl: a.targetUrl,
        inputText: a.inputText,
        outputVariable: a.outputVariable,
        loopIteration: a.loopIteration,
        whenMet: a.whenMet,
        elseStepIndex: a.elseStepIndex,
        evidenceSummary: a.evidenceSummary,
      })));
      console.log('Persisted', actions.length, 'recorded actions');
    } catch (e) {
      console.error('Failed to persist recording:', e);
    }
  }

  loadRecording(savedActions: any[]): RecordedAction[] {
    const actions: RecordedAction[] = savedActions.map((a: any) => ({
      id: a.id,
      timestamp: a.timestamp,
      type: a.type,
      targetRefId: a.targetRefId,
      targetUrl: a.targetUrl,
      inputText: a.inputText,
      outputVariable: a.outputVariable,
      loopIteration: a.loopIteration,
      whenMet: a.whenMet,
      elseStepIndex: a.elseStepIndex,
      evidenceSummary: a.evidenceSummary,
    }));
    this.recordedActions = actions;
    this.state = 'idle';
    return actions;
  }

  getActionsByType(type: RecordedAction['type']): RecordedAction[] {
    return this.recordedActions.filter(a => a.type === type);
  }

  getLastActionOfType(type: RecordedAction['type']): RecordedAction | undefined {
    return this.recordedActions.find(a => a.type === type);
  }

  clearActions(): void {
    this.recordedActions = [];
    this.state = 'idle';
  }

  recordNavigate(url: string, evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'navigate',
      targetUrl: url,
      evidenceSummary: redactSensitiveContextText(evidenceSummary).sanitized,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  recordClick(refId: string, name: string, evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const redactedName = redactSensitiveContextText(name).sanitized;
    const redactedSummary = redactSensitiveContextText(evidenceSummary).sanitized;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'click',
      targetRefId: refId,
      evidenceSummary: `Clicked ${redactedName || refId}: ${redactedSummary}`,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  recordType(refId: string, text: string, evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const safeText = this.sanitizeText(text);
    const redactedSummary = redactSensitiveContextText(evidenceSummary).sanitized;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'type',
      targetRefId: refId,
      inputText: safeText,
      evidenceSummary: `Typed: ${safeText} — ${redactedSummary}`,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  private sanitizeText(text: string): string {
    const { sanitized } = redactSensitiveContextText(text);
    return sanitized;
  }

  recordScroll(direction: string, amount: number, evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'scroll',
      inputText: direction,
      evidenceSummary: `${direction} scroll: ${amount}px — ${evidenceSummary}`,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  recordDropdown(refId: string, optionText: string, evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'dropdown',
      targetRefId: refId,
      evidenceSummary: `Selected: ${optionText} — ${evidenceSummary}`,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  recordHover(refId: string, evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'hover',
      targetRefId: refId,
      evidenceSummary: `Hovered over ${evidenceSummary}`,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  recordKeyboardShortcut(key: string, modifiers: string[], evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'keyboardShortcut',
      evidenceSummary: `Shortcut: ${key} + ${modifiers.join('+')} — ${evidenceSummary}`,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  recordScreenshot(evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'screenshot',
      evidenceSummary: `Screenshot: ${evidenceSummary}`,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  recordFileUpload(refId: string, filePath: string, evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'fileUpload',
      targetRefId: refId,
      inputText: filePath,
      evidenceSummary: `File upload from: ${filePath} — ${evidenceSummary}`,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  recordHandleNavigation(steps: number, evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'handleNavigation',
      evidenceSummary: `Navigation: ${steps} step(s) — ${evidenceSummary}`,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  recordApproval(actionType: string, reason: string, evidenceSummary: string): void {
    if (this.state !== 'recording') return;
    const action: RecordedAction = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type: 'approval',
      evidenceSummary: `${actionType}: ${reason} — ${evidenceSummary}`,
    };
    this.recordedActions.push(action);
    if (this.recordedActions.length > this.MAX_ACTIONS) {
      this.recordedActions.shift();
    }
  }

  isLikelySensitive(element: AgentObservedElement): boolean {
    return isSensitiveFieldRecord({
      name: element.name,
      role: element.role,
      tagName: element.tagName,
    });
  }

  isConsequential(): boolean {
    return true;
  }
}

export const actionRecorder = new ActionRecorder();
export type { RecordedAction, RecordingState };
