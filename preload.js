const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('jarvis', {
  ask: t => ipcRenderer.invoke('ask', t),
  tasks: () => ipcRenderer.invoke('tasks'),
  headlines: () => ipcRenderer.invoke('headlines'),
  mic: () => ipcRenderer.invoke('mic'),
  status: () => ipcRenderer.invoke('status'),
  devices: () => ipcRenderer.invoke('devices'),
  saveSettings: v => ipcRenderer.invoke('saveSettings', v),
  testAudio: () => ipcRenderer.invoke('testAudio'),
  played: () => ipcRenderer.send('played'),
  startup: () => ipcRenderer.invoke('startup'),
  fullscreen: () => ipcRenderer.invoke('fullscreen'),
  permReply: (id, choice) => ipcRenderer.send('perm', id, choice),
  on: cb => ipcRenderer.on('ui', (_e, m) => cb(m)),
});
