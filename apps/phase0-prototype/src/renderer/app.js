const tabStrip = document.getElementById('tab-strip');
const intentForm = document.getElementById('intent-form');
const intentInput = document.getElementById('intent-input');
const sessionBadge = document.getElementById('session-badge');
const ollamaPill = document.getElementById('ollama-pill');
const sidebar = document.getElementById('sidebar');
const inspectorOutput = document.getElementById('inspector-output');
const objectiveInput = document.getElementById('agent-objective');

let sidebarOpen = false;

function renderState(state) {
  if (!state) return;

  tabStrip.innerHTML = '';
  for (const tab of state.tabs) {
    const item = document.createElement('div');
    item.className = `tab-item${tab.id === state.activeTabId ? ' active' : ''}`;
    item.setAttribute('role', 'tab');
    item.setAttribute('aria-selected', String(tab.id === state.activeTabId));

    const label = document.createElement('span');
    label.className = 'tab-title';
    label.textContent = `${tab.isPrivate ? '[P] ' : ''}${tab.title || tab.url || 'New Tab'}`;
    item.appendChild(label);

    if (state.tabs.length > 1) {
      const closeBtn = document.createElement('button');
      closeBtn.className = 'tab-close';
      closeBtn.textContent = '×';
      closeBtn.title = 'Close tab';
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        window.verbAPI.closeTab(tab.id);
      });
      item.appendChild(closeBtn);
    }

    item.addEventListener('click', () => {
      window.verbAPI.switchTab(tab.id);
    });
    tabStrip.appendChild(item);
  }

  const active = state.tabs.find((t) => t.id === state.activeTabId);
  if (active) {
    if (document.activeElement !== intentInput) {
      intentInput.value = active.url || '';
    }
    sessionBadge.textContent = active.isPrivate ? 'PRIVATE' : 'PERSIST';
    sessionBadge.classList.toggle('private', Boolean(active.isPrivate));
    document.getElementById('btn-back').disabled = !active.canGoBack;
    document.getElementById('btn-forward').disabled = !active.canGoForward;
  }
}

window.verbAPI.onStateChange(renderState);

document.getElementById('btn-new-tab').addEventListener('click', () => {
  window.verbAPI.createTab({ isPrivate: false });
});
document.getElementById('btn-private-tab').addEventListener('click', () => {
  window.verbAPI.createTab({ isPrivate: true });
});
document.getElementById('btn-back').addEventListener('click', () => window.verbAPI.goBack());
document.getElementById('btn-forward').addEventListener('click', () => window.verbAPI.goForward());
document.getElementById('btn-reload').addEventListener('click', () => window.verbAPI.reload());
document.getElementById('btn-stop').addEventListener('click', () => window.verbAPI.stop());

intentForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await window.verbAPI.navigate(intentInput.value);
  if (res && !res.ok) {
    inspectorOutput.textContent = `Navigation blocked: ${res.reason}`;
  }
});

document.getElementById('btn-sidebar').addEventListener('click', async () => {
  sidebarOpen = !sidebarOpen;
  sidebar.classList.toggle('hidden', !sidebarOpen);
  await window.verbAPI.toggleSidebar(sidebarOpen);
});

document.getElementById('btn-observe').addEventListener('click', async () => {
  inspectorOutput.textContent = 'Observing active WebContentsView via CDP Accessibility.getFullAXTree...';
  const result = await window.verbAPI.observePage();
  inspectorOutput.textContent = JSON.stringify(result, null, 2);
});

document.getElementById('btn-propose').addEventListener('click', async () => {
  const objective = objectiveInput.value.trim();
  if (!objective) {
    inspectorOutput.textContent = 'Enter an objective first.';
    return;
  }
  inspectorOutput.textContent = 'Running local Ollama proposal + Verb Guard policy evaluation...';
  const result = await window.verbAPI.proposeAction(objective);
  inspectorOutput.textContent = JSON.stringify(result, null, 2);
});

(async () => {
  const status = await window.verbAPI.checkOllama();
  if (status.available) {
    ollamaPill.textContent = `AI: ${status.defaultModel || 'Ollama Ready'}`;
    ollamaPill.classList.add('ok');
  } else {
    ollamaPill.textContent = 'AI: Offline (Browsing Active)';
  }
})();
