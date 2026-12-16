const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('verbAPI', {
  createTab: (options) => ipcRenderer.invoke('verb:tab:create', options),
  switchTab: (tabId) => ipcRenderer.invoke('verb:tab:switch', tabId),
  closeTab: (tabId) => ipcRenderer.invoke('verb:tab:close', tabId),
  navigate: (input) => ipcRenderer.invoke('verb:nav:go', input),
  goBack: () => ipcRenderer.invoke('verb:nav:back'),
  goForward: () => ipcRenderer.invoke('verb:nav:forward'),
  reload: () => ipcRenderer.invoke('verb:nav:reload'),
  stop: () => ipcRenderer.invoke('verb:nav:stop'),
  observePage: () => ipcRenderer.invoke('verb:agent:observe'),
  checkOllama: () => ipcRenderer.invoke('verb:ai:status'),
  proposeAction: (objective) => ipcRenderer.invoke('verb:agent:propose', objective),
  executeProposal: (proposal) => ipcRenderer.invoke('verb:agent:execute', proposal),
  toggleSidebar: (open) => ipcRenderer.invoke('verb:ui:sidebar', open),
  onStateChange: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('verb:state', handler);
    return () => ipcRenderer.removeListener('verb:state', handler);
  },
});
