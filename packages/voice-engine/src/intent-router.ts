import { classifyIntent } from '@verb/intent-engine';
import type {
  AutopilotWorkflowKind,
  IntelligenceTaskMode,
  SearchEngineId,
  VoiceRouteDecision,
} from '@verb/shared-types';

export interface VoiceRouteContext {
  searchEngine?: SearchEngineId;
  autopilotEnabled?: boolean;
  hasActiveAutopilot?: boolean;
  activeAutopilotObjective?: string | null;
  isSpeaking?: boolean;
}

const APPROVAL_ATTEMPT_RE =
  /^(?:yes[,\s]+)?(?:i\s+)?(?:approve|authorize|confirm|allow|accept|deny|reject)\b(?:\s+(?:it|this|that|the\s+(?:action|approval|purchase|payment|form|request)))?\s*[.!]?$/i;
const APPROVAL_ATTEMPT_I18N_RE =
  /^(?:हाँ[,\s]+)?(?:मंजूरी|मंजूर|स्वीकार|अनुमोदन|अनुमति|allow|approve)\s*(?:दो|द्या|करो|करा|कर)?\s*[.!]?$/iu;

const CONSEQUENTIAL_EN_RE =
  /\b(?:send|submit|apply|buy|purchase|checkout|delete|remove|publish|upload|transfer|sign\s*up|log\s*in|fill\s+(?:and\s+)?submit|complete\s+(?:the\s+)?(?:purchase|payment|application)|book\s+(?:a|the|my|flight|hotel|table|ticket|appointment)|reserve\s+(?:a|the|my|flight|hotel|table|ticket)|order\s+(?:a|the|my|food|groceries|now|it)|pay\s+(?:the|my|bill|invoice|now)|post\s+(?:on|to|this|it)|share\s+(?:on|to)|message\s+(?:on|to)|email\s+(?:to|the))\b/i;
const CONSEQUENTIAL_I18N_RE =
  /(?:भेजो|भेज\s*दो|सबमिट|जमा\s*करो|आवेदन\s*करो|खरीदो|खरीद\s*लो|ऑर्डर\s*करो|भुगतान\s*करो|पे\s*करो|डिलीट\s*करो|हटाओ|पोस्ट\s*करो|अपलोड\s*करो|बुक\s*करो|लॉग\s*इन|पाठवा|पाठव\s*दे|अर्ज\s*करा|विकत\s*घ्या|ऑर्डर\s*करा|पैसे\s*भरा|डिलीट\s*करा|काढा|पोस्ट\s*करा|अपलोड\s*करा|बुक\s*करा)/iu;
const CONSEQUENTIAL_ROMAN_RE =
  /\b(?:email|mail|message|msg|form|application|order|payment|paise|paise|ticket)\b.{0,40}\b(?:bhejo|bhej\s*do|submit|karo|kar\s*do|kharido|kharid\s*lo|pay\s*karo|delete\s*karo|hata\s*do|post\s*karo|upload\s*karo|book\s*karo)\b|\b(?:bhejo|submit\s*karo|kharido|kharid\s*lo|order\s*karo|pay\s*karo|delete\s*karo|hata\s*do|post\s*karo|book\s*karo|apply\s*karo)\b/i;

const APPROVAL_ACTION_RE = /\b(?:approve|authorize|confirm|deny|reject|accept|allow)\b/i;
const APPROVAL_I18N_RE =
  /(?:मंजूरी|मंजूर|स्वीकृति|स्वीकार|अनुमोदन|अनुमति|मंजुरी|पुष्टी|नाकार|नकार)/u;
const APPROVAL_ROMAN_RE =
  /\b(?:manjuri|manzoori|manjoor|anumati|swikar|approve|authorize|confirm|deny|reject)\b/i;

const SESSION_STOP_RE =
  /^(?:stop|stop\s+it|stop\s+talking|stop\s+speaking|be\s+quiet|quiet|shut\s+up|never\s+mind|that(?:'s|\s+is)\s+enough|cancel|रुको|रुक\s+जाओ|बंद\s+करो|बोलना\s+बंद\s+करो|चुप\s+रहो|थांबा|थांब|बंद\s+करा|बोलणे\s+थांबवा|गप्प\s+राहा|ruko|band\s+karo|chup\s+raho|thamba|thamb|bolna\s+band\s+karo|gappe\s+raha)\s*[.!?]*$/iu;
const MUTE_RE =
  /^(?:mute|mute\s+(?:the\s+)?(?:mic|microphone)|microphone\s+off|mic\s+off|म्यूट|माइक\s+बंद\s+करो|माइक\s+बंद\s+करा|माइक्रोफोन\s+बंद\s+करो|माइक्रोफोन\s+बंद\s+करा|mute\s+karo|mic\s+band\s+karo)\s*[.!?]*$/iu;
const PAUSE_VOICE_RE = /^(?:pause|hold on|wait|रुको|थांबा)\s*[.!?]*$/iu;
const RESUME_VOICE_RE = /^(?:resume|continue|go on|फिर\s+से\s+शुरू|पुढे\s+चला)\s*[.!?]*$/iu;
const CANCEL_TASK_RE =
  /\b(?:cancel|stop|end|abort)\s+(?:the\s+)?(?:task|autopilot|agent|workflow)\b|(?:टास्क|ऑटोपायलट|काम|एजेंट).*(?:रद्द|बंद|थांबव|रोक|रोको)/iu;
const PAUSE_TASK_RE =
  /\b(?:pause|hold)\s+(?:the\s+)?(?:task|autopilot|agent|workflow)\b|(?:टास्क|ऑटोपायलट|काम|एजेंट).*(?:रोको|रोक|थांबवा|थांबव)/iu;
const RESUME_TASK_RE =
  /\b(?:resume|continue|restart)\s+(?:the\s+)?(?:task|autopilot|agent|workflow)\b|(?:टास्क|ऑटोपायलट|काम|एजेंट).*(?:फिर\s+से|पुन्हा|सुरू|चालू)/iu;
const PROGRESS_RE =
  /\b(?:status|progress|what(?:'s|\s+is)\s+(?:the\s+)?(?:status|progress)|what\s+are\s+you\s+doing|how(?:'s|\s+is)\s+it\s+going|where\s+are\s+you|what\s+have\s+you\s+done)\b|(?:स्टेटस|प्रगति|प्रगती|क्या\s+कर\s+रहे\s+हो|काय\s+करत\s+आहेस|काय\s+करत\s+आहात|अभी\s+क्या\s+कर\s+रहे)/iu;
const REVISE_TASK_RE =
  /^(?:only\s+include|filter\s+(?:by|to)|also\s+(?:look\s+for|include|find)|make\s+sure|change\s+(?:the\s+)?(?:task|objective)|update\s+(?:the\s+)?(?:task|objective)|add\s+(?:a\s+)?constraint|केवल|सिर्फ|सिर्फ़|फक्त|बदलो|बदला|बदल|(?:टास्क|काम|ऑटोपायलट).*(?:बदल|अपडेट))/iu;
const READ_ALOUD_RE =
  /^(?:read|read\s+aloud|read\s+(?:this|the)\s+(?:page|article|selection|text)|पढ़ो|पढ़\s+कर\s+सुनाओ|पढ़कर\s+सुनाओ|वाचा|वाचून\s+दाखवा|मोठ्याने\s+वाचा)(?![\p{L}\p{N}])/iu;
const NOTES_START_RE =
  /^(?:take|start|make|record|create)\s+(?:a\s+)?(?:voice\s+)?note\b|(?:नोट|टीप)\s*(?:लो|बनाओ|करो|करा|घ्या)(?![\p{L}\p{N}])/iu;
const AUTOPILOT_START_RE =
  /^(?:please\s+)?(?:start|begin|launch|run|kick\s*off)\s+(?:an?\s+)?(?:verb\s+)?(?:autopilot|flow|agent|task|workflow)\b|^(?:please\s+)?(?:autopilot|flow|agent)\b|^(?:please\s+)?(?:research|investigate|gather|collect)\b|^(?:ऑटोपायलट|संशोधन|शोध|रिसर्च)(?![\p{L}\p{N}])/iu;
const SUMMARY_PAGE_RE =
  /(?:summarize|explain|what\s+does\s+(?:this|the)\s+(?:page|article)|सारांश|समझाओ|व्याख्या|समजाव|सारांश\s+द्या).*(?:page|article|पेज|पान)|(?:page|article|पेज|पान).*(?:summarize|explain|सारांश|समझाओ|समजाव)/iu;

const QUESTION_RE =
  /[?？]\s*$|^(?:what|who|when|where|why|how|which|whose|is|are|can|could|should|would|tell\s+me|explain|summarize|define|translate|help\s+me|compare)\b|(?:क्या|कैसे|क्यों|कौन|कहाँ|कब|कितना|समझाओ|बताओ|सारांश|मदद)(?![\p{L}\p{M}\p{N}])|(?:काय|कसे|का|कोण|कुठे|केव्हा|किती|समजाव|सांगा|सारांश|मदत)(?![\p{L}\p{M}\p{N}])/iu;

const VOICE_EN_REWRITES: Array<{ re: RegExp; command: string }> = [
  {
    re: /^(?:open|show|go\s+to)\s+(?:the\s+|my\s+)?bookmarks?(?:\s+(?:page|manager|list))?(?:\s+in\s+verb(?:\s+browser)?)?$/i,
    command: 'open bookmarks',
  },
  {
    re: /^(?:open|show|go\s+to)\s+(?:the\s+|my\s+)?history(?:\s+(?:page|list))?(?:\s+in\s+verb(?:\s+browser)?)?$/i,
    command: 'show history',
  },
  {
    re: /^(?:open|show|go\s+to)\s+(?:the\s+|my\s+)?downloads?(?:\s+(?:page|list))?$/i,
    command: 'show downloads',
  },
  {
    re: /^(?:open|show)\s+(?:the\s+)?privacy(?:\s+(?:settings|center|page))?$/i,
    command: 'open privacy',
  },
  {
    re: /^(?:open|show)\s+(?:the\s+)?(?:verb\s+)?(?:pulse|model\s+manager|ai\s+(?:settings|setup|models))$/i,
    command: 'open pulse',
  },
  {
    re: /^(?:open|show)\s+(?:the\s+)?reader(?:\s+mode)?$/i,
    command: 'open reader mode',
  },
  {
    re: /^(?:open|show)\s+(?:the\s+)?(?:autopilot|agent)(?:\s+(?:panel|sidebar))?$/i,
    command: 'open autopilot',
  },
  {
    re: /^(?:open|show)\s+(?:the\s+)?intelligence(?:\s+(?:panel|sidebar))?$/i,
    command: 'open intelligence',
  },
];

const MULTILINGUAL_COMMANDS: Array<{ re: RegExp; commandText: string; label: string }> = [
  {
    re: /(?:बुकमार्क|bookmark).*(?:खोलो|खोल|उघडा|उघड|kholo|ughada|khol)/iu,
    commandText: 'open_bookmarks',
    label: 'Open bookmarks',
  },
  {
    re: /(?:इतिहास|history).*(?:खोलो|खोल|उघडा|उघड|kholo|ughada|dikhao|दिखाओ)/iu,
    commandText: 'show_history',
    label: 'Show history',
  },
  {
    re: /(?:डाउनलोड|downloads?).*(?:खोलो|खोल|उघडा|उघड|kholo|ughada|दिखाओ)/iu,
    commandText: 'show_downloads',
    label: 'Show downloads',
  },
  {
    re: /(?:नया|नवीन|new)\s*(?:टैब|टॅब|tab).*(?:खोलो|खोल|उघडा|उघड|kholo|ughada)?/iu,
    commandText: 'new_tab',
    label: 'Open new tab',
  },
  {
    re: /(?:टैब|टॅब|tab).*(?:बंद\s*करो|बंद\s*करा|band\s*karo|band\s*kara)/iu,
    commandText: 'close_tab',
    label: 'Close current tab',
  },
  {
    re: /(?:पीछे|मागे|back)\s*(?:जाओ|जा|ja|chala|चला)?/iu,
    commandText: 'go_back',
    label: 'Go back',
  },
  {
    re: /(?:आगे|पुढे|forward)\s*(?:जाओ|जा|ja|chala|चला)?/iu,
    commandText: 'go_forward',
    label: 'Go forward',
  },
  {
    re: /(?:रीलोड|रिफ्रेश|reload|refresh).*(?:करो|करा|karo|kara)?/iu,
    commandText: 'reload_page',
    label: 'Reload page',
  },
  {
    re: /(?:रीडर|reader)\s*(?:मोड|mode).*(?:खोलो|खोल|उघडा|उघड|kholo|ughada)?/iu,
    commandText: 'open_reader_mode',
    label: 'Open reader mode',
  },
  {
    re: /(?:प्राइवेसी|गोपनीयता|privacy).*(?:खोलो|खोल|उघडा|उघड|kholo|ughada|settings)/iu,
    commandText: 'open_privacy_settings',
    label: 'Open privacy',
  },
  {
    re: /(?:pulse|मॉडल|models?|मॉडेल).*(?:खोलो|खोल|उघडा|उघड|kholo|ughada|settings|सेटिंग्स)?/iu,
    commandText: 'open_pulse',
    label: 'Open Verb Pulse',
  },
];

function cleanTranscript(transcript: string): string {
  return transcript
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeEnglish(text: string): string {
  let t = text
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/^(?:hey\s+)?verb[,\s]+/i, '')
    .replace(/^(?:please\s+)/i, '')
    .replace(/^(?:(?:can|could|would|will)\s+you\s+)/i, '')
    .replace(/\bplease\b/gi, '')
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  for (const rewrite of VOICE_EN_REWRITES) {
    if (rewrite.re.test(t)) return rewrite.command;
  }
  // A few natural spoken variants map to the deterministic command grammar.
  t = t.replace(/^open\s+(?:the\s+)?(?:bookmarks?|history|downloads?)\s+(?:page|tab|list)$/i, (m) => m);
  return t;
}

function isQuestionLike(text: string): boolean {
  return QUESTION_RE.test(text);
}

function isPoliteActionRequest(text: string): boolean {
  return /^(?:can|could|would|will)\s+you\b/i.test(text) || /^क्या\s+(?:तुम|आप)\b/u.test(text);
}

function detectApprovalAttempt(text: string): boolean {
  const t = text.trim();
  return APPROVAL_ATTEMPT_RE.test(t) || APPROVAL_ATTEMPT_I18N_RE.test(t);
}

function detectConsequentialAction(text: string): string | null {
  const t = text.trim();
  const approvalLike =
    APPROVAL_ACTION_RE.test(t) || APPROVAL_I18N_RE.test(t) || APPROVAL_ROMAN_RE.test(t);
  const actionLike =
    CONSEQUENTIAL_EN_RE.test(t) || CONSEQUENTIAL_I18N_RE.test(t) || CONSEQUENTIAL_ROMAN_RE.test(t) || approvalLike;
  if (!actionLike) return null;
  // Read-only how-to questions are answered, never executed.
  if (isQuestionLike(t) && !isPoliteActionRequest(t)) return null;
  if (/^(?:draft|write|compose|prepare)\b/i.test(t) && !/\b(?:send|submit|upload|post)\b/i.test(t)) {
    return null;
  }
  if (approvalLike) return 'approval';
  if (CONSEQUENTIAL_I18N_RE.test(t) || CONSEQUENTIAL_ROMAN_RE.test(t)) return 'external_action';
  if (/\b(?:send|email|message|share|post|upload|publish|call)\b/i.test(t)) return 'communication';
  if (/\b(?:buy|purchase|order|checkout|pay|book|reserve|transfer)\b/i.test(t)) return 'financial';
  if (/\b(?:submit|apply|fill)\b/i.test(t)) return 'form_submission';
  if (/\b(?:delete|remove)\b/i.test(t)) return 'data_deletion';
  return 'external_action';
}

function inferAssistantMode(text: string): IntelligenceTaskMode {
  const t = text.toLowerCase();
  if (/^(?:summarize|summary)|\bsummary\b|सारांश|सारांश\s+द्या/u.test(t)) return 'summarize';
  if (/^(?:explain|simplify)|\bexplain\b|समझाओ|व्याख्या|समजाव/u.test(t)) return 'explain';
  if (/^(?:translate)|\btranslate\b|अनुवाद|भाषांतर/u.test(t)) return 'translate';
  if (/^(?:compare)|\bcompare\b|तुलना/u.test(t)) return 'compare';
  if (/\bnotes?\b|flashcard|quiz|study|नोट|टीप/u.test(t)) return 'study';
  if (/^(?:draft|write|compose)\b|लिखो|लिहा/u.test(t)) return 'write';
  return 'chat';
}

function workflowKindFrom(objective: string): AutopilotWorkflowKind {
  const t = objective.toLowerCase();
  if (/documentation|tutorial|install|api\s+docs|developer\s+guide/.test(t)) return 'documentation_research';
  if (/form|fill|prepare|submit|apply/.test(t)) return 'form_preparation';
  if (/internship|job|career|hiring/.test(t)) return 'internship_discovery';
  if (/product|price|laptop|compare|comparison|best\s+\w+/.test(t)) return 'product_comparison';
  if (/click|step|dynamic|navigate|interact/.test(t)) return 'dynamic_interaction';
  return 'general_task';
}

function clarify(message: string, reason?: string): VoiceRouteDecision {
  return {
    kind: 'clarify',
    confidence: 0.35,
    label: 'Needs clarification',
    spokenReply: message,
    payload: { clarification: message, reason },
  };
}

function blocked(category: string): VoiceRouteDecision {
  const message =
    'I cannot perform or approve that action by voice. Please review it yourself in the browser or Verb Guard. Spoken words never authorize consequential actions.';
  return {
    kind: 'blocked_consequential',
    confidence: 1,
    label: 'Blocked consequential voice action',
    spokenReply: message,
    payload: { reason: message, consequentialCategory: category },
  };
}

/**
 * Deterministic multilingual voice intent router. This runs before any LLM and
 * is the only path allowed to trigger browser commands or Autopilot state
 * changes from speech. It never approves a pending action.
 */
export function routeVoiceUtterance(
  transcript: string,
  context: VoiceRouteContext = {}
): VoiceRouteDecision {
  const text = cleanTranscript(transcript);
  if (!text) return clarify('I did not catch that. Please try again.', 'empty_transcript');
  if (/^(?:um+|uh+|hmm+|ah+|अरे|उम)$/i.test(text)) {
    return clarify('I did not catch an actionable request. Please say it again.', 'filler_only');
  }
  if (
    /^(?:that|this|it|those|these|him|her|them|yes|no|okay|ok|maybe|something|anything|वह|यह|हाँ|नहीं|ठीक|हो|ते|हे|होय|नाही)\s*[.!?]*$/iu.test(
      text
    )
  ) {
    return clarify('Did you want me to search for that, or ask Verb a question?', 'ambiguous_short_input');
  }

  // Spoken approval is never accepted, even if it looks like a yes/no confirmation.
  if (detectApprovalAttempt(text)) return blocked('approval');

  const consequential = detectConsequentialAction(text);
  if (consequential) return blocked(consequential);

  // Immediate local controls, deterministic and language-independent.
  if (MUTE_RE.test(text)) {
    return {
      kind: 'session_mute',
      confidence: 1,
      label: 'Mute microphone',
      spokenReply: 'Microphone muted.',
      payload: {},
    };
  }
  if (SESSION_STOP_RE.test(text)) {
    return {
      kind: 'session_stop',
      confidence: 1,
      label: 'Stop voice',
      spokenReply: 'Stopped.',
      payload: {},
    };
  }

  if (CANCEL_TASK_RE.test(text)) {
    if (!context.hasActiveAutopilot) {
      return clarify('There is no active Autopilot task to cancel.', 'no_active_autopilot');
    }
    return {
      kind: 'autopilot_cancel',
      confidence: 1,
      label: 'Cancel Autopilot task',
      spokenReply: 'Cancelling the Autopilot task.',
      payload: {},
    };
  }
  if (PAUSE_TASK_RE.test(text)) {
    if (!context.hasActiveAutopilot) {
      return clarify('There is no active Autopilot task to pause.', 'no_active_autopilot');
    }
    return {
      kind: 'autopilot_pause',
      confidence: 1,
      label: 'Pause Autopilot task',
      spokenReply: 'Pausing the Autopilot task.',
      payload: {},
    };
  }
  if (RESUME_TASK_RE.test(text)) {
    if (!context.hasActiveAutopilot) {
      return clarify('There is no paused Autopilot task to resume.', 'no_active_autopilot');
    }
    return {
      kind: 'autopilot_resume',
      confidence: 1,
      label: 'Resume Autopilot task',
      spokenReply: 'Resuming the Autopilot task.',
      payload: {},
    };
  }
  if (PAUSE_VOICE_RE.test(text)) {
    return {
      kind: 'session_pause',
      confidence: 0.9,
      label: 'Pause voice',
      spokenReply: 'Paused.',
      payload: {},
    };
  }
  if (RESUME_VOICE_RE.test(text)) {
    return {
      kind: 'session_resume',
      confidence: 0.9,
      label: 'Resume voice',
      spokenReply: 'Resuming.',
      payload: {},
    };
  }

  if (PROGRESS_RE.test(text) && (context.hasActiveAutopilot || /\b(?:autopilot|task|flow|agent)\b|(?:ऑटोपायलट|टास्क|काम)/iu.test(text))) {
    return {
      kind: 'autopilot_progress',
      confidence: 0.95,
      label: 'Autopilot progress',
      spokenReply: 'Here is the latest Autopilot status.',
      payload: {},
    };
  }

  if (REVISE_TASK_RE.test(text) && !isQuestionLike(text)) {
    if (!context.hasActiveAutopilot) {
      return clarify(
        'No Autopilot task is active. Start a task first, then I can add that constraint.',
        'no_active_autopilot'
      );
    }
    return {
      kind: 'autopilot_revise',
      confidence: 0.85,
      label: 'Revise Autopilot objective',
      spokenReply: 'Adding that constraint to the active task and revalidating its permissions.',
      payload: { objective: text },
    };
  }

  if (READ_ALOUD_RE.test(text)) {
    return {
      kind: 'read_aloud',
      confidence: 0.95,
      label: 'Read aloud',
      spokenReply: 'Reading aloud.',
      payload: {},
    };
  }
  if (NOTES_START_RE.test(text)) {
    return {
      kind: 'notes_start',
      confidence: 0.95,
      label: 'Start voice note',
      spokenReply: 'Starting a voice note.',
      payload: {},
    };
  }

  // Multilingual deterministic browser commands.
  for (const entry of MULTILINGUAL_COMMANDS) {
    if (entry.re.test(text)) {
      return {
        kind: 'browser_command',
        confidence: 0.95,
        label: entry.label,
        spokenReply: `${entry.label}.`,
        payload: { commandText: entry.commandText },
      };
    }
  }

  // Page summary/explain requests should attach the current page before asking the assistant.
  if (SUMMARY_PAGE_RE.test(text)) {
    return {
      kind: 'assistant_qa',
      confidence: 0.9,
      label: 'Ask about current page',
      spokenReply: '',
      payload: {
        query: text,
        assistantTaskMode: inferAssistantMode(text),
        attachCurrentPage: true,
      },
    };
  }

  // English browser commands via the deterministic Tier 1 parser.
  const normalized = normalizeEnglish(text);
  const tier1 = classifyIntent(normalized, context.searchEngine ?? 'duckduckgo');
  if (tier1.kind === 'command') {
    return {
      kind: 'browser_command',
      confidence: 0.95,
      label: tier1.label,
      spokenReply: `${tier1.label}.`,
      payload: { commandText: tier1.command },
    };
  }
  if (tier1.kind === 'url') {
    return {
      kind: 'navigate',
      confidence: 0.95,
      label: tier1.label,
      spokenReply: `Opening ${tier1.normalizedUrl}.`,
      payload: { normalizedUrl: tier1.normalizedUrl, query: normalized },
    };
  }
  if (tier1.kind === 'ask') {
    return {
      kind: 'assistant_qa',
      confidence: 0.85,
      label: tier1.label,
      spokenReply: '',
      payload: {
        query: tier1.prompt,
        assistantTaskMode: tier1.suggestedTaskMode,
        attachCurrentPage: tier1.suggestAttachCurrentPage,
      },
    };
  }

  // Explicit Autopilot start phrases (including research/collect intents).
  if (AUTOPILOT_START_RE.test(text)) {
    if (context.hasActiveAutopilot) {
      return clarify(
        'An Autopilot task is already running. Say "stop the task" first, or ask me to revise the current objective.',
        'overlapping_autopilot'
      );
    }
    if (context.autopilotEnabled === false) {
      return clarify(
        'Autopilot is disabled in Verb Guard. Enable it there before starting a task by voice.',
        'autopilot_disabled'
      );
    }
    const objective = text
      .replace(
        /^(?:please\s+)?(?:start|begin|launch|run|kick\s*off)\s+(?:an?\s+)?(?:verb\s+)?(?:autopilot|flow|agent|task|workflow)\b(?:\s+(?:to|for))?\s*/i,
        ''
      )
      .replace(/^(?:please\s+)?(?:autopilot|flow|agent)\b\s*(?:to|for|start|run)?\s*/i, '')
      .trim();
    if (objective.length < 4) {
      return clarify('What should the Autopilot task research or compare?', 'missing_objective');
    }
    return {
      kind: 'autopilot_start',
      confidence: 0.9,
      label: 'Start Autopilot task',
      spokenReply:
        'I will prepare a bounded Autopilot plan. Review the plan and any approvals visually before it proceeds.',
      payload: { objective: objective.slice(0, 2000), workflowKind: workflowKindFrom(objective) },
    };
  }

  if (tier1.kind === 'act') {
    if (context.hasActiveAutopilot) {
      return clarify(
        'An Autopilot task is already running. Say "stop the task" first, or ask me to revise the current objective.',
        'overlapping_autopilot'
      );
    }
    if (context.autopilotEnabled === false) {
      return clarify(
        'Autopilot is disabled in Verb Guard. Enable it there before starting a task by voice.',
        'autopilot_disabled'
      );
    }
    return {
      kind: 'autopilot_start',
      confidence: 0.9,
      label: tier1.label,
      spokenReply:
        'I will prepare a bounded Autopilot plan. Review the plan and any approvals visually before it proceeds.',
      payload: { objective: tier1.objective.slice(0, 2000), workflowKind: tier1.suggestedWorkflow },
    };
  }

  // Explicit search commands (English handled by classify; Devanagari/romanized here).
  const searchMatch =
    /^(?:search(?:\s+for)?|google|look\s+up)\s+(.+)$/i.exec(normalized) ??
    /^(?:खोजो|खोज|सर्च\s*करो|ढूंढो|शोधा|शोध\s*करा|सर्च\s*करा)\s+(.+)$/iu.exec(text) ??
    /^(?:search\s*karo|dhundo|khojo)\s+(.+)$/i.exec(text);
  if (searchMatch?.[1]) {
    const query = searchMatch[1].trim();
    if (query.length >= 2) {
      return {
        kind: 'search',
        confidence: 0.9,
        label: `Search: ${query}`,
        spokenReply: `Searching for ${query}.`,
        payload: { query },
      };
    }
  }

  // Devanagari/romanized open URL.
  const openMatch = /^(?:खोलो|खोल|उघडा|उघड|ओपन\s*करो|open\s*karo)\s+(.+)$/iu.exec(text);
  if (openMatch?.[1]) {
    const target = openMatch[1].trim();
    const nav = classifyIntent(`open ${target}`, context.searchEngine ?? 'duckduckgo');
    if (nav.kind === 'url') {
      return {
        kind: 'navigate',
        confidence: 0.85,
        label: nav.label,
        spokenReply: `Opening ${nav.normalizedUrl}.`,
        payload: { normalizedUrl: nav.normalizedUrl, query: target },
      };
    }
    return clarify(
      `I could not resolve "${target}" as a safe website address. Say the full domain, for example example dot com.`,
      'unresolved_url'
    );
  }

  if (tier1.kind === 'search') {
    // Explicit search prefixes are safe; short noun queries default to a web
    // search, while conversational sentences go to Verb Intelligence.
    const explicitSearch = /^(?:search|google|duckduckgo|look\s+up)\b/i.test(normalized);
    const words = text.split(/\s+/).filter(Boolean).length;
    if (explicitSearch || (!isQuestionLike(text) && words <= 5)) {
      const query = tier1.query.trim();
      if (query.length >= 2) {
        return {
          kind: 'search',
          confidence: explicitSearch ? 0.95 : 0.7,
          label: tier1.label,
          spokenReply: `Searching for ${query}.`,
          payload: { query },
        };
      }
    }
  }

  if (isQuestionLike(text) || text.split(/\s+/).filter(Boolean).length >= 3) {
    return {
      kind: 'assistant_qa',
      confidence: isQuestionLike(text) ? 0.8 : 0.65,
      label: 'Ask Verb',
      spokenReply: '',
      payload: {
        query: text,
        assistantTaskMode: inferAssistantMode(text),
        attachCurrentPage: /\b(?:this|current)\s+(?:page|article|website)|(?:इस|यह|हा|हे)\s+(?:पेज|पान|लेख)/iu.test(text),
      },
    };
  }

  if (/^(?:open|visit|go\s+to)\b/i.test(normalized)) {
    return clarify(
      'I could not resolve that as a safe website address. Try the full domain, such as example dot com.',
      'unresolved_url'
    );
  }

  return clarify('Did you want me to search for that, or ask Verb a question?', 'ambiguous_short_input');
}
