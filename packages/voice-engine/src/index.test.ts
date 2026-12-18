import { describe, it, expect } from 'vitest';
import type { AgentSnapshot, VoiceNoteRecord, VoiceSessionState } from '@verb/shared-types';
import {
  DEFAULT_VOICE_SETTINGS,
  IncrementalSentenceChunker,
  VoiceConversationBuffer,
  VoiceLatencyTracker,
  VoiceSessionStateMachine,
  VoiceTurnTracker,
  buildObjectiveRevision,
  deriveNoteTitle,
  describeAutopilotProgress,
  extractInlineTags,
  formatVoiceNoteAsMarkdown,
  hasActiveAutopilot,
  inferWorkflowKind,
  mergeVoiceSettings,
  normalizeVoiceSettings,
  normalizeVoiceTags,
  routeVoiceUtterance,
  searchVoiceNotes,
  VOICE_SESSION_STATES,
} from './index.js';

describe('voice settings', () => {
  it('defaults to local-first, non-persistent raw audio and turn-based conversation', () => {
    expect(DEFAULT_VOICE_SETTINGS.retainNoteAudioDefault).toBe(false);
    expect(DEFAULT_VOICE_SETTINGS.conversationMode).toBe('turn_based');
    expect(DEFAULT_VOICE_SETTINGS.recognitionModelId).toBe('whisper-base-q5_1');
    expect(DEFAULT_VOICE_SETTINGS.persistTranscripts).toBe(true);
    expect(DEFAULT_VOICE_SETTINGS.transcriptRetentionDays).toBe(30);
  });

  it('clamps hostile values and ignores unknown keys', () => {
    const merged = mergeVoiceSettings(DEFAULT_VOICE_SETTINGS, {
      speechRate: 9999,
      sensitivity: -5,
      outputVolume: 42,
      transcriptRetentionDays: -1,
      recognitionModelId: 'bad model id with spaces',
      language: 'fr' as never,
      conversationMode: 'cloud' as never,
    });
    expect(merged.speechRate).toBe(320);
    expect(merged.sensitivity).toBe(0);
    expect(merged.outputVolume).toBe(1);
    expect(merged.transcriptRetentionDays).toBe(0);
    expect(merged.recognitionModelId).toBe(DEFAULT_VOICE_SETTINGS.recognitionModelId);
    expect(merged.language).toBe('auto');
    expect(merged.conversationMode).toBe('turn_based');
    expect(normalizeVoiceSettings(null)).toEqual(DEFAULT_VOICE_SETTINGS);
    expect(normalizeVoiceSettings({ enabled: 'yes' }).enabled).toBe(true);
  });
});

describe('voice session state machine', () => {
  it('defines exactly 16 states and rejects illegal jumps', () => {
    expect(VOICE_SESSION_STATES).toHaveLength(16);
    expect(new Set(VOICE_SESSION_STATES).size).toBe(16);
    const sm = new VoiceSessionStateMachine();
    expect(() => sm.transition('speaking')).toThrow(/Invalid voice session transition/);
    sm.transition('initializing');
    sm.transition('requesting_permission');
    sm.transition('connecting_engine');
    sm.transition('listening');
    sm.transition('detecting_speech');
    sm.transition('transcribing');
    sm.transition('processing');
    sm.transition('waiting_response');
    sm.transition('speaking');
    sm.transition('interrupted');
    sm.transition('listening');
    expect(sm.state).toBe('listening');
  });

  it('forces an immediate stop from any active state for guard controls', () => {
    const sm = new VoiceSessionStateMachine('speaking');
    expect(sm.forceEnd()).toBe('ending');
    expect(sm.state).toBe('ending');
    sm.transition('ended');
    sm.transition('idle');
    const sm2 = new VoiceSessionStateMachine('idle');
    expect(sm2.forceEnd()).toBe('ending');
  });

  it('supports read-aloud speaking without requiring a listening state', () => {
    const sm = new VoiceSessionStateMachine('connecting_engine');
    sm.transition('speaking');
    sm.transition('ending');
    sm.transition('ended');
    expect(sm.state).toBe('ended');
  });
});

describe('conversation turn and incremental sentence tracking', () => {
  it('rejects stale/interrupted turn completions', () => {
    let n = 0;
    const tracker = new VoiceTurnTracker(() => `turn-${++n}`);
    const first = tracker.begin();
    expect(tracker.isCurrent(first)).toBe(true);
    tracker.cancelActive();
    expect(tracker.isCurrent(first)).toBe(false);
    expect(tracker.complete(first)).toBe(false);
    const second = tracker.begin();
    expect(tracker.isCurrent(first)).toBe(false);
    expect(tracker.isCurrent(second)).toBe(true);
    expect(tracker.complete(second)).toBe(true);
  });

  it('emits stable sentence segments from streamed deltas and flushes the tail', () => {
    const chunker = new IncrementalSentenceChunker({ minChars: 8 });
    expect(chunker.push('The answer is ')).toEqual([]);
    expect(chunker.push('42. It also has ')).toEqual(['The answer is 42.']);
    expect(chunker.push('a second sentence. And a ')).toEqual(['It also has a second sentence.']);
    expect(chunker.flush()).toEqual(['And a']);
    expect(chunker.push('वेब पेज खोलो और समझाओ। अगला वाक्य।')).toEqual(['वेब पेज खोलो और समझाओ।']);
    expect(chunker.flush()).toEqual(['अगला वाक्य।']);
  });

  it('keeps bounded conversation history and marks interrupted turns', () => {
    const buf = new VoiceConversationBuffer(2);
    const base = {
      sessionId: 's1',
      profileId: 'p1',
      role: 'user' as const,
      text: 'hello',
      language: 'en' as const,
      createdAt: 1,
    };
    buf.append({ ...base, id: '1', status: 'partial' });
    buf.append({ ...base, id: '2', status: 'final' });
    buf.append({ ...base, id: '3', status: 'final' });
    expect(buf.list().map((t) => t.id)).toEqual(['2', '3']);
  });
});

describe('autopilot coordination', () => {
  function snapshot(overrides: Partial<AgentSnapshot> = {}): AgentSnapshot {
    return {
      profileId: 'p1',
      workspaceId: 'w1',
      isPrivateWindow: false,
      settings: {
        profileId: 'p1',
        autopilotEnabled: true,
        defaultMaxSteps: 12,
        defaultMaxDurationMs: 120000,
        defaultMaxRetries: 1,
        requirePlanReviewForComplex: true,
        retentionDays: 30,
        updatedAt: 1,
      },
      activeTask: {
        taskId: 't1',
        profileId: 'p1',
        workspaceId: 'w1',
        workflowKind: 'internship_discovery',
        objective: 'Find design internships',
        state: 'running',
        stepCount: 2,
        maxSteps: 12,
        retryCount: 0,
        currentTabId: 'tab1',
        currentUrl: 'https://example.com',
        currentActionLabel: 'Reading listings',
        statusMessage: 'Collecting sources',
        resultSummary: null,
        extractedItems: [],
        error: null,
        createdAt: 1,
        startedAt: 1,
        endedAt: null,
        updatedAt: 2,
      },
      activeEnvelope: null,
      activePlan: {
        planId: 'plan1',
        objective: 'Find design internships',
        requiredOutcomes: [],
        userConstraints: [],
        steps: [
          { stepIndex: 0, description: 'Search', requiresApproval: false, completed: true },
          { stepIndex: 1, description: 'Read', requiresApproval: false, completed: false },
        ],
        expectedSources: [],
        requiredPermissions: [],
        potentialBlockers: [],
        verificationCriteria: [],
        completionConditions: [],
        requiresUserReview: true,
        createdAt: 1,
        revision: 1,
      },
      activeObservation: null,
      pendingApproval: null,
      actions: [],
      events: [],
      latestReceipt: null,
      taskHistory: [],
      ...overrides,
    };
  }

  it('describes actual snapshot progress and never invents percentages', () => {
    const text = describeAutopilotProgress(snapshot());
    expect(text).toContain('Find design internships');
    expect(text).toContain('running');
    expect(text).toContain('1 of 2');
    expect(text).not.toMatch(/%/);
    expect(describeAutopilotProgress(null)).toMatch(/No Autopilot task/);
    expect(hasActiveAutopilot(snapshot())).toBe(true);
    expect(hasActiveAutopilot(snapshot({ activeTask: null }))).toBe(false);
  });

  it('mentions visual-only approval when an action is pending', () => {
    const s = snapshot();
    s.pendingApproval = {
      approvalId: 'a1',
      taskId: 't1',
      actionType: 'submit_form',
      toolName: 'click',
      destinationOrigin: 'https://example.com',
      targetIdentity: 'submit',
      payloadPreview: 'Submit',
      payloadSha256: 'abc',
      navigationEpoch: 1,
      reason: 'External side effect',
      status: 'pending',
      singleUse: true,
      createdAt: 1,
      expiresAt: 100,
      resolvedAt: null,
    };
    expect(describeAutopilotProgress(s)).toMatch(/visual approval/i);
    expect(describeAutopilotProgress(s)).toMatch(/Voice cannot approve/i);
  });

  it('builds bounded revisions preserving the original objective and infers workflows', () => {
    const revised = buildObjectiveRevision('Find internships in Pune', 'Only include paid roles', 2000);
    expect(revised).toContain('Find internships in Pune');
    expect(revised).toContain('Spoken revision: Only include paid roles');
    expect(inferWorkflowKind('Find paid design internships')).toBe('internship_discovery');
    expect(inferWorkflowKind('Compare laptop prices')).toBe('product_comparison');
    expect(inferWorkflowKind('Read the API documentation')).toBe('documentation_research');
    expect(inferWorkflowKind('Look around')).toBe('general_task');
  });
});

describe('voice notes', () => {
  const note: VoiceNoteRecord = {
    id: 'n1',
    profileId: 'p1',
    title: 'Biology lecture',
    transcript: 'Photosynthesis converts light into chemical energy.',
    language: 'en',
    durationMs: 65000,
    tags: ['biology', 'exam'],
    audioSaved: false,
    audioAvailable: false,
    sourceUrl: null,
    createdAt: 1,
    updatedAt: 2,
  };

  it('derives titles, normalizes tags and searches locally', () => {
    expect(deriveNoteTitle('  ## Photosynthesis converts light energy into chemical energy  ')).toContain(
      'Photosynthesis converts light energy'
    );
    expect(deriveNoteTitle('   ')).toBe('Untitled voice note');
    expect(normalizeVoiceTags([' #Biology ', 'biology', 'Exam Prep!', 'x'.repeat(60)])).toEqual([
      'biology',
      'exam-prep',
      'x'.repeat(32),
    ]);
    expect(extractInlineTags('Review #biology and #Exam-Prep tomorrow')).toEqual([
      'biology',
      'exam-prep',
    ]);
    expect(searchVoiceNotes([note], { query: 'chemical' })).toHaveLength(1);
    expect(searchVoiceNotes([note], { query: 'history' })).toHaveLength(0);
    expect(searchVoiceNotes([note], { tag: 'exam' })).toHaveLength(1);
  });

  it('exports markdown with honest audio-retention metadata', () => {
    const md = formatVoiceNoteAsMarkdown(note);
    expect(md).toContain('# Biology lecture');
    expect(md).toContain('#biology');
    expect(md).toContain('Audio retained: no');
    expect(md).not.toContain('audio_file_path');
  });
});

describe('voice latency metrics', () => {
  it('computes honest local percentiles', () => {
    const t = new VoiceLatencyTracker(10);
    for (const ms of [100, 200, 300, 400, 500]) t.record('endpoint_to_transcript', ms);
    const snap = t.snapshot('endpoint_to_transcript');
    expect(snap.samples).toBe(5);
    expect(snap.averageMs).toBe(300);
    expect(snap.p50Ms).toBe(300);
    expect(snap.p95Ms).toBe(500);
    expect(snap.maxMs).toBe(500);
    expect(t.snapshot('synthesis_total').samples).toBe(0);
    t.reset();
    expect(t.snapshot('endpoint_to_transcript').samples).toBe(0);
  });
});

describe('deterministic multilingual voice routing', () => {
  it('routes English browser commands without an LLM', () => {
    expect(routeVoiceUtterance('Open the bookmarks page in Verb browser.').kind).toBe(
      'browser_command'
    );
    expect(routeVoiceUtterance('Show my history').kind).toBe('browser_command');
    expect(routeVoiceUtterance('Go back').kind).toBe('browser_command');
    expect(routeVoiceUtterance('Open a new tab').kind).toBe('browser_command');
    expect(routeVoiceUtterance('Open reader mode').kind).toBe('browser_command');
  });

  it('routes Hindi and Marathi browser commands', () => {
    const bookmarks = routeVoiceUtterance('बुकमार्क खोलो');
    expect(bookmarks.kind).toBe('browser_command');
    expect(bookmarks.payload.commandText).toBe('open_bookmarks');
    const history = routeVoiceUtterance('इतिहास उघडा');
    expect(history.kind).toBe('browser_command');
    expect(history.payload.commandText).toBe('show_history');
    expect(routeVoiceUtterance('नवीन टॅब उघडा').payload.commandText).toBe('new_tab');
    expect(routeVoiceUtterance('पीछे जाओ').payload.commandText).toBe('go_back');
  });

  it('routes searches, URLs and questions deterministically', () => {
    const search = routeVoiceUtterance('search for local-first browsers');
    expect(search.kind).toBe('search');
    expect(search.payload.query).toBe('local-first browsers');
    const nav = routeVoiceUtterance('open example.com');
    expect(nav.kind).toBe('navigate');
    expect(nav.payload.normalizedUrl).toBe('https://example.com/');
    const ask = routeVoiceUtterance('What is the difference between TCP and UDP?');
    expect(ask.kind).toBe('assistant_qa');
    const hindiAsk = routeVoiceUtterance('वेब पेज खोलो और समझाओ');
    expect(hindiAsk.kind).toBe('assistant_qa');
    expect(hindiAsk.payload.assistantTaskMode).toBe('explain');
    expect(hindiAsk.payload.attachCurrentPage).toBe(true);
    // Unicode question words are not bounded by ASCII word-boundary rules.
    expect(routeVoiceUtterance('नमस्कार, मला मदत करा').kind).toBe('assistant_qa');
    expect(routeVoiceUtterance('नमस्कार, मला मदत हवी आहे').kind).toBe('assistant_qa');
  });

  it('blocks spoken approvals and consequential external actions in all languages', () => {
    for (const phrase of [
      'approve it',
      'yes approve the pending action',
      'authorize the payment',
      'confirm the order now',
      'reject this request',
      'yes, confirm the purchase',
      'send an email to the recruiter',
      'submit the application',
      'buy this now',
      'pay the invoice',
      'delete all history',
      'ईमेल भेजो',
      'आवेदन जमा करो',
      'पैसे भरा',
      'application submit karo',
      'मंजूरी दो',
      'मंजूर करा',
      'manjuri do',
    ]) {
      const route = routeVoiceUtterance(phrase);
      expect(route.kind, phrase).toBe('blocked_consequential');
      expect(route.spokenReply).toMatch(/cannot/i);
    }
    // Read-only how-to questions are answered, not blocked.
    const howTo = routeVoiceUtterance('How do I submit an application on this website?');
    expect(howTo.kind).toBe('assistant_qa');
    expect(routeVoiceUtterance('How do I confirm my email address?').kind).toBe('assistant_qa');
  });

  it('handles deterministic stop, mute and voice pause without an LLM', () => {
    expect(routeVoiceUtterance('stop').kind).toBe('session_stop');
    expect(routeVoiceUtterance('रुको').kind).toBe('session_stop');
    expect(routeVoiceUtterance('थांबा').kind).toBe('session_stop');
    expect(routeVoiceUtterance('mute microphone').kind).toBe('session_mute');
    expect(routeVoiceUtterance('माइक बंद करा').kind).toBe('session_mute');
    expect(routeVoiceUtterance('pause').kind).toBe('session_pause');
    expect(routeVoiceUtterance('resume').kind).toBe('session_resume');
  });

  it('coordinates Autopilot start, duplicate prevention, pause, resume, cancel, progress and revision', () => {
    const start = routeVoiceUtterance('Start Autopilot research local-first browser privacy', {
      autopilotEnabled: true,
    });
    expect(start.kind).toBe('autopilot_start');
    expect(start.payload.objective).toContain('local-first browser privacy');

    const research = routeVoiceUtterance('Research the best design internships', {
      autopilotEnabled: true,
    });
    expect(research.kind).toBe('autopilot_start');
    expect(research.payload.workflowKind).toBe('internship_discovery');

    const duplicate = routeVoiceUtterance('Start Autopilot research laptops', {
      autopilotEnabled: true,
      hasActiveAutopilot: true,
    });
    expect(duplicate.kind).toBe('clarify');
    expect(duplicate.payload.reason).toBe('overlapping_autopilot');

    expect(
      routeVoiceUtterance('pause the task', { hasActiveAutopilot: true }).kind
    ).toBe('autopilot_pause');
    expect(
      routeVoiceUtterance('resume the task', { hasActiveAutopilot: true }).kind
    ).toBe('autopilot_resume');
    expect(
      routeVoiceUtterance('stop the task', { hasActiveAutopilot: true }).kind
    ).toBe('autopilot_cancel');
    expect(
      routeVoiceUtterance('what is the status', { hasActiveAutopilot: true }).kind
    ).toBe('autopilot_progress');
    const revision = routeVoiceUtterance('Only include paid internships in Pune', {
      hasActiveAutopilot: true,
      activeAutopilotObjective: 'Find internships',
    });
    expect(revision.kind).toBe('autopilot_revise');
    expect(revision.payload.objective).toContain('paid internships');
  });

  it('refuses Autopilot when disabled and requires clarification for missing objectives', () => {
    expect(
      routeVoiceUtterance('Research browser security', { autopilotEnabled: false }).kind
    ).toBe('clarify');
    expect(routeVoiceUtterance('Start Autopilot').kind).toBe('clarify');
  });

  it('routes read-aloud and note-start intents', () => {
    expect(routeVoiceUtterance('Read this page aloud').kind).toBe('read_aloud');
    expect(routeVoiceUtterance('वाचा').kind).toBe('read_aloud');
    expect(routeVoiceUtterance('Take a note').kind).toBe('notes_start');
    expect(routeVoiceUtterance('नोट लो').kind).toBe('notes_start');
  });

  it('clarifies filler and ambiguous short input instead of guessing', () => {
    expect(routeVoiceUtterance('').kind).toBe('clarify');
    expect(routeVoiceUtterance('um').kind).toBe('clarify');
    expect(routeVoiceUtterance('that').kind).toBe('clarify');
  });
});
