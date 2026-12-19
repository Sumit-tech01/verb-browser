import crypto from 'node:crypto';
import { redactSensitiveContextText } from '@verb/context-engine';
import { isConsequentialControlRecord, isSensitiveFieldRecord } from '@verb/permission-engine';
import { validateWebUrl } from '@verb/security';
import type { AgentObservedElement, AgentPageObservation } from '@verb/shared-types';

export interface CdpDebuggableWebContents {
  getURL(): string;
  getTitle(): string;
  isLoading(): boolean;
  canGoBack(): boolean;
  canGoForward(): boolean;
  focus(): void;
  sendInputEvent(input: {
    type: 'mouseWheel';
    x: number;
    y: number;
    deltaX: number;
    deltaY: number;
    canScroll?: boolean;
  }): void;
  debugger: {
    isAttached(): boolean;
    attach(protocolVersion?: string): void;
    sendCommand(method: string, commandParams?: Record<string, unknown>): Promise<unknown>;
  };
}

export interface InternalObservedRef {
  element: AgentObservedElement;
  backendDOMNodeId: number;
}

const INTERACTIVE_AX_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'combobox',
  'checkbox',
  'radio',
  'menuitem',
  'tab',
  'option',
]);

function axVal(prop: unknown): unknown {
  return prop && typeof prop === 'object' && 'value' in prop
    ? (prop as { value?: unknown }).value
    : undefined;
}

function pairsToObject(attrList: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(attrList)) return out;
  for (let i = 0; i + 1 < attrList.length; i += 2) {
    out[String(attrList[i]).toLowerCase()] = String(attrList[i + 1]);
  }
  return out;
}

async function ensureDebuggerAttached(wc: CdpDebuggableWebContents): Promise<void> {
  if (!wc.debugger.isAttached()) {
    wc.debugger.attach('1.3');
  }
  await wc.debugger.sendCommand('Accessibility.enable');
  await wc.debugger.sendCommand('DOM.enable');
}

export async function observePageViaCdp(input: {
  wc: CdpDebuggableWebContents;
  profileId: string;
  tabId: string;
  navigationEpoch: number;
  observationGen: number;
  visibleInLayout: boolean;
  scrollY?: number;
  scrollHeight?: number;
  viewportHeight?: number;
}): Promise<{
  observation: AgentPageObservation;
  refHandles: Map<string, InternalObservedRef>;
}> {
  const started = performance.now();
  await ensureDebuggerAttached(input.wc);

  const url = input.wc.getURL();
  let origin = '';
  try {
    origin = new URL(url).origin;
  } catch {
    origin = '';
  }

  const axResult = (await input.wc.debugger.sendCommand('Accessibility.getFullAXTree')) as {
    nodes?: Array<{
      ignored?: boolean;
      role?: unknown;
      name?: unknown;
      value?: unknown;
      backendDOMNodeId?: number;
    }>;
  };

  const nodes = axResult.nodes ?? [];
  const elements: AgentObservedElement[] = [];
  const refHandles = new Map<string, InternalObservedRef>();
  const headings: string[] = [];
  const textFragments: string[] = [];
  const links: Array<{ text: string; url: string }> = [];
  const formFields: Array<{ refId: string; [k: string]: unknown }> = [];
  const interactiveElements: Array<{ refId: string; [k: string]: unknown }> = [];
  const detectedPatterns: { hasSearchBox: boolean; hasLoginForm: boolean; hasNavigation: boolean; hasFooter: boolean } = { hasSearchBox: false, hasLoginForm: false, hasNavigation: false, hasFooter: false };
  let refCounter = 1;

  for (const node of nodes) {
    if (node.ignored) continue;
    const role = String(axVal(node.role) || '').toLowerCase();
    const name = String(axVal(node.name) || '').trim();

    if (role === 'heading' && name && headings.length < 20) {
      headings.push(redactSensitiveContextText(name).sanitized.slice(0, 200));
    }

    if ((role === 'statictext' || role === 'heading' || role === 'paragraph' || role === 'cell') && name) {
      if (textFragments.length < 80) {
        textFragments.push(redactSensitiveContextText(name).sanitized);
      }
    }

    if (!INTERACTIVE_AX_ROLES.has(role) || !node.backendDOMNodeId) {
      continue;
    }

    let tagName = '';
    let inputType = '';
    let autocomplete = '';
    let idAttr = '';
    let nameAttr = '';
    let placeholderAttr = '';
    let hrefAttr = '';

    try {
      const desc = (await input.wc.debugger.sendCommand('DOM.describeNode', {
        backendNodeId: node.backendDOMNodeId,
        depth: 0,
      })) as { node?: { nodeName?: string; attributes?: string[] } };

      tagName = String(desc.node?.nodeName || '');
      const attrs = pairsToObject(desc.node?.attributes);
      inputType = attrs.type || '';
      autocomplete = attrs.autocomplete || '';
      idAttr = attrs.id || '';
      nameAttr = attrs.name || '';
      placeholderAttr = attrs.placeholder || '';
      hrefAttr = attrs.href || '';
    } catch {
      // Element may have detached mid-observation.
      continue;
    }

    if (role === 'link' && hrefAttr && links.length < 20) {
      try {
        const resolved = new URL(hrefAttr, url).toString();
        const check = validateWebUrl(resolved);
        if (check.ok && check.url && !check.isInternalNewTab) {
          links.push({ text: name.slice(0, 120) || check.url, url: check.url });
        }
      } catch {
        // Ignore unparseable hrefs.
      }
    }

    const sensitive = isSensitiveFieldRecord({
      name,
      role,
      tagName,
      inputType,
      autocomplete,
      idAttr,
      nameAttr,
      placeholderAttr,
    });

    const consequentialHint = isConsequentialControlRecord({
      name,
      role,
      tagName,
      inputType,
      idAttr,
      nameAttr,
    });

    // Exclude password/hidden values strictly from observation previews.
    const rawVal = axVal(node.value);
    const valuePreview =
      !sensitive && typeof rawVal === 'string' && rawVal.trim()
        ? redactSensitiveContextText(rawVal.trim()).sanitized.slice(0, 120)
        : undefined;

    const refId = `e${refCounter++}`;
    const observed: AgentObservedElement = {
      refId,
      role,
      name: redactSensitiveContextText(name).sanitized.slice(0, 140),
      tagName,
      inputType: inputType || undefined,
      autocomplete: autocomplete || undefined,
      valuePreview,
      sensitive,
      consequentialHint,
      profileId: input.profileId,
      tabId: input.tabId,
      origin,
      frameId: 'main',
      navigationEpoch: input.navigationEpoch,
      observationGen: input.observationGen,
    };

    elements.push(observed);
    refHandles.set(refId, { element: observed, backendDOMNodeId: node.backendDOMNodeId });

    // 9C: Classify form-related and interactive elements
    const formRelatedRoles = new Set(['textbox', 'searchbox', 'combobox', 'email', 'password', 'tel']);
    const isFormRelated = formRelatedRoles.has(role);
    const isInteractive = INTERACTIVE_AX_ROLES.has(role);
    const isDisabled = name && name.includes('disabled');
    const isHidden = role === 'separator';

    if (isFormRelated) {
      formFields.push({
        refId,
        role,
        name: redactSensitiveContextText(name).sanitized.slice(0, 120),
        type: inputType || '',
        isSensitive: sensitive,
        isDisabled: isDisabled,
      });
    }

    if (isInteractive) {
      interactiveElements.push({
        refId,
        role,
        name: redactSensitiveContextText(name).sanitized.slice(0, 120),
      });
    }

    // 9C: Detect page patterns
    const nameLower = (name || '').toLowerCase();
    if (role === 'searchbox' || (role === 'textbox' && nameLower.includes('search'))) {
      detectedPatterns.hasSearchBox = true;
    }
    if ((role === 'form' || role === 'groupbox') && nameLower.includes('login')) {
      detectedPatterns.hasLoginForm = true;
    }
    if (nameLower && (nameLower.includes('menu') || nameLower.includes('nav'))) {
      detectedPatterns.hasNavigation = true;
    }
    if (role === 'footer' || (nameLower && nameLower.includes('footer'))) {
      detectedPatterns.hasFooter = true;
    }

    if (elements.length >= 65) break;
  }

  const rawExcerpt = textFragments.join(' | ').slice(0, 5000);
  const { sanitized: cleanExcerpt } = redactSensitiveContextText(rawExcerpt);

  return {
    observation: {
      observationId: `obs-${crypto.randomUUID().slice(0, 8)}`,
      profileId: input.profileId,
      tabId: input.tabId,
      origin,
      url,
      title: input.wc.getTitle(),
      isLoading: input.wc.isLoading(),
      canGoBack: input.wc.canGoBack(),
      canGoForward: input.wc.canGoForward(),
      scrollY: input.scrollY ?? 0,
      scrollHeight: input.scrollHeight ?? 0,
      viewportHeight: input.viewportHeight ?? 0,
      visibleInLayout: input.visibleInLayout,
      navigationEpoch: input.navigationEpoch,
      observationGen: input.observationGen,
      contentTrustLevel: 'untrusted_web',
      headings,
      textExcerpt: cleanExcerpt,
      elements,
      links,
      forms: [],
      formFields,
      interactiveElements,
      pageMetadata: {
        detectedTables: [],
        pageStructure: {
          mainRole: '',
          landmarkRoles: [],
          nestedFrames: 0,
        },
        detectedPatterns,
      },
      observedAt: Date.now(),
      extractionDurationMs: Math.round(performance.now() - started),
    },
    refHandles,
  };
}

export async function verifyLiveElementSensitivity(
  wc: CdpDebuggableWebContents,
  element: AgentObservedElement,
  backendDOMNodeId: number
): Promise<boolean> {
  await ensureDebuggerAttached(wc);
  const desc = (await wc.debugger.sendCommand('DOM.describeNode', {
    backendNodeId: backendDOMNodeId,
    depth: 0,
  })) as { node?: { nodeName?: string; attributes?: string[] } };
  const attrs = pairsToObject(desc.node?.attributes);
  return isSensitiveFieldRecord({
    ...element,
    tagName: desc.node?.nodeName || element.tagName,
    inputType: attrs.type || element.inputType,
    autocomplete: attrs.autocomplete || element.autocomplete,
    idAttr: attrs.id,
    nameAttr: attrs.name,
    placeholderAttr: attrs.placeholder,
  });
}

export async function getNodeCenterCdp(
  wc: CdpDebuggableWebContents,
  backendNodeId: number
): Promise<{ x: number; y: number }> {
  try {
    const res = (await wc.debugger.sendCommand('DOM.getContentQuads', {
      backendNodeId,
    })) as { quads?: number[][] };
    const first = res.quads?.[0];
    if (first && first.length >= 8) {
      return {
        x: (first[0]! + first[2]! + first[4]! + first[6]!) / 4,
        y: (first[1]! + first[3]! + first[5]! + first[7]!) / 4,
      };
    }
  } catch {
    // Fallback below
  }

  const box = (await wc.debugger.sendCommand('DOM.getBoxModel', {
    backendNodeId,
  })) as { model?: { content?: number[]; border?: number[] } };
  const pts = box.model?.content || box.model?.border;
  if (!pts || pts.length < 8) {
    throw new Error('Target element is detached or has zero layout geometry.');
  }
  return {
    x: (pts[0]! + pts[2]! + pts[4]! + pts[6]!) / 4,
    y: (pts[1]! + pts[3]! + pts[5]! + pts[7]!) / 4,
  };
}

export async function getNodeBoxCdp(
  wc: CdpDebuggableWebContents,
  backendNodeId: number
): Promise<{ content: number[]; border: number[] }> {
  await ensureDebuggerAttached(wc);
  const box = (await wc.debugger.sendCommand('DOM.getBoxModel', {
    backendNodeId,
  })) as { model?: { content?: number[]; border?: number[] } };
  if (!box.model?.content || !box.model?.border) {
    throw new Error('Target element is detached or has zero layout geometry.');
  }
  return { content: box.model.content, border: box.model.border };
}

export async function clickCdpNode(
  wc: CdpDebuggableWebContents,
  backendNodeId: number
): Promise<{ x: number; y: number }> {
  await ensureDebuggerAttached(wc);
  wc.focus();
  await wc.debugger.sendCommand('DOM.scrollIntoViewIfNeeded', { backendNodeId });
  const { x, y } = await getNodeCenterCdp(wc, backendNodeId);
  await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x,
    y,
    button: 'none',
  });
  await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
  await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
  return { x, y };
}

export async function typeIntoCdpNode(
  wc: CdpDebuggableWebContents,
  backendNodeId: number,
  text: string
): Promise<void> {
  await ensureDebuggerAttached(wc);
  wc.focus();
  await wc.debugger.sendCommand('DOM.scrollIntoViewIfNeeded', { backendNodeId });
  await wc.debugger.sendCommand('DOM.focus', { backendNodeId });
  await wc.debugger.sendCommand('Input.insertText', { text });
}
