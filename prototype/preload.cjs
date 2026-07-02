const { contextBridge, ipcRenderer } = require('electron');

// レンダラープロセス（UI側）へ安全にネイティブ機能を露出させるブリッジAPI
contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: () => true,
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  scanFolder: (folderPath) => ipcRenderer.invoke('scan-folder', folderPath),
  organizeFiles: (folderPath, mapping) => ipcRenderer.invoke('organize-files', folderPath, mapping)
});
