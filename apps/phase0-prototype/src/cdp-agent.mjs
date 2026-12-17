/**
 * Controlled internal CDP agent adapter using Electron's webContents.debugger.
 * Never opens a remote TCP debugging port and never exposes arbitrary JS evaluation to LLMs.
 */

import { evaluateToolProposal, isSensitiveElement } from './policy.mjs';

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
]);

function axVal(prop) {
  return prop && typeof prop === 'object' ? prop.value : undefined;
}

function pairsToObject(attrList = []) {
  const out = {};
  for (let i = 0; i + 1 < attrList.length; i += 2) {
    out[String(attrList[i]).toLowerCase()] = String(attrList[i + 1]);
  }
  return out;
}

async function ensureDebugger(webContents) {
  if (!webContents.debugger.isAttached()) {
    webContents.debugger.attach('1.3');
  }
  await webContents.debugger.sendCommand('Accessibility.enable');
  await webContents.debugger.sendCommand('DOM.enable');
}

/**
 * Observes the active tab via Accessibility.getFullAXTree + bounded DOM metadata.
 * Stores epoch-bound references in tabState.elementRefs.
 */
export async function observePage(tabState) {
  const { webContents } = tabState.view;
  await ensureDebugger(webContents);

  const { nodes = [] } = await webContents.debugger.sendCommand('Accessibility.getFullAXTree');

  const interactiveElements = [];
  const textFragments = [];
  const refMap = new Map();
  let refCounter = 1;

  for (const node of nodes) {
    if (node.ignored) continue;
    const role = String(axVal(node.role) || '').toLowerCase();
    const name = String(axVal(node.name) || '').trim();

    if ((role === 'statictext' || role === 'heading' || role === 'paragraph') && name) {
      if (textFragments.length < 40) {
        textFragments.push(name);
      }
    }

    if (!INTERACTIVE_AX_ROLES.has(role) || !node.backendDOMNodeId) {
      continue;
    }

    let inputType = '';
    let autocomplete = '';
    let idAttr = '';
    let nameAttr = '';

    try {
      const { node: domNode } = await webContents.debugger.sendCommand('DOM.describeNode', {
        backendNodeId: node.backendDOMNodeId,
        depth: 0,
      });
      const attrs = pairsToObject(domNode?.attributes);
      inputType = attrs.type || '';
      autocomplete = attrs.autocomplete || '';
      idAttr = attrs.id || '';
      nameAttr = attrs.name || '';
    } catch {
      // Node may have detached mid-observation; skip attribute enrichment gracefully.
    }

    const refId = `e${refCounter++}`;
    const record = {
      refId,
      role,
      name: name.slice(0, 120),
      backendDOMNodeId: node.backendDOMNodeId,
      navigationEpoch: tabState.navigationEpoch,
      inputType,
      autocomplete,
      idAttr,
      nameAttr,
    };
    record.sensitive = isSensitiveElement(record);

    refMap.set(refId, record);
    interactiveElements.push({
      refId: record.refId,
      role: record.role,
      name: record.name,
      inputType: record.inputType || undefined,
      sensitive: record.sensitive,
    });

    if (interactiveElements.length >= 60) break;
  }

  tabState.elementRefs = refMap;

  return {
    tabId: tabState.id,
    url: webContents.getURL(),
    title: webContents.getTitle(),
    navigationEpoch: tabState.navigationEpoch,
    contentTrustLevel: 'untrusted_web_content',
    textExcerpt: textFragments.join(' | ').slice(0, 1800),
    interactiveElements,
  };
}

/**
 * Resolves a backendDOMNodeId to viewport center coordinates via DOM.getContentQuads / DOM.getBoxModel.
 */
async function getNodeCenter(webContents, backendNodeId) {
  try {
    const { quads } = await webContents.debugger.sendCommand('DOM.getContentQuads', { backendNodeId });
    if (Array.isArray(quads) && quads.length > 0 && quads[0].length >= 8) {
      const q = quads[0];
      const x = (q[0] + q[2] + q[4] + q[6]) / 4;
      const y = (q[1] + q[3] + q[5] + q[7]) / 4;
      return { x, y };
    }
  } catch {
    // Fallback to getBoxModel below.
  }

  const { model } = await webContents.debugger.sendCommand('DOM.getBoxModel', { backendNodeId });
  const border = model?.content || model?.border;
  if (!border || border.length < 8) {
    throw new Error('Target element has no visible layout geometry.');
  }
  const x = (border[0] + border[2] + border[4] + border[6]) / 4;
  const y = (border[1] + border[3] + border[5] + border[7]) / 4;
  return { x, y };
}

export async function clickElement(tabState, refId, policyContext) {
  const decision = evaluateToolProposal(
    { tool: 'clickElement', args: { refId } },
    {
      ...policyContext,
      currentEpoch: tabState.navigationEpoch,
      elementRefs: tabState.elementRefs,
    }
  );
  if (!decision.allowed) {
    return { ok: false, blocked: true, decision };
  }

  const { webContents } = tabState.view;
  await ensureDebugger(webContents);
  webContents.focus();
  await webContents.debugger.sendCommand('DOM.scrollIntoViewIfNeeded', {
    backendNodeId: decision.refRecord.backendDOMNodeId,
  });
  await new Promise((r) => setTimeout(r, 30));

  const { x, y } = await getNodeCenter(webContents, decision.refRecord.backendDOMNodeId);

  await webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x,
    y,
    button: 'none',
  });
  await webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
  await webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 40));

  return { ok: true, clicked: { refId, role: decision.refRecord.role, name: decision.refRecord.name, x, y } };
}

export async function typeText(tabState, refId, text, policyContext) {
  const decision = evaluateToolProposal(
    { tool: 'typeText', args: { refId, text } },
    {
      ...policyContext,
      currentEpoch: tabState.navigationEpoch,
      elementRefs: tabState.elementRefs,
    }
  );
  if (!decision.allowed) {
    return { ok: false, blocked: true, decision };
  }

  const { webContents } = tabState.view;
  await ensureDebugger(webContents);

  // Double-check live DOM attributes right before typing (TOCTOU protection).
  const { node: liveNode } = await webContents.debugger.sendCommand('DOM.describeNode', {
    backendNodeId: decision.refRecord.backendDOMNodeId,
    depth: 0,
  });
  const liveAttrs = pairsToObject(liveNode?.attributes);
  if (isSensitiveElement({ ...decision.refRecord, inputType: liveAttrs.type || '', autocomplete: liveAttrs.autocomplete || '' })) {
    return {
      ok: false,
      blocked: true,
      decision: {
        allowed: false,
        decision: 'deny',
        reason: 'Live DOM re-check detected a sensitive input field; typing blocked.',
      },
    };
  }

  await webContents.debugger.sendCommand('DOM.focus', {
    backendNodeId: decision.refRecord.backendDOMNodeId,
  });
  await webContents.debugger.sendCommand('Input.insertText', { text });

  return { ok: true, typed: { refId, length: text.length } };
}

export async function scrollPage(tabState, deltaY = 400) {
  const { webContents } = tabState.view;
  const amount = Number(deltaY) || 400;
  // Use Electron's native input event API for scrolling so hidden/background tabs
  // never deadlock waiting on CDP mouseWheel compositor ACKs.
  webContents.sendInputEvent({
    type: 'mouseWheel',
    x: 200,
    y: 200,
    deltaX: 0,
    deltaY: -amount,
    canScroll: true,
  });
  return { ok: true, deltaY: amount };
}
