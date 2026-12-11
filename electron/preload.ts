const { contextBridge, ipcRenderer, webFrame } = require('electron');

import {operations} from './api';

const usesMacTitleBar = process.platform === 'darwin';

if (process.isMainFrame && process.argv.includes('--trace-page-input')) {
  for (const type of ['focus', 'blur']) {
    window.addEventListener(type, () => ipcRenderer.send('window:input-trace', type));
  }
  for (const type of ['pointerdown', 'keydown', 'wheel']) {
    let lastInput = -Infinity;
    window.addEventListener(type, event => {
      if (!event.isTrusted || event.timeStamp - lastInput < 500) return;
      lastInput = event.timeStamp;
      ipcRenderer.send('window:input-trace', type);
    }, { capture: true, passive: true });
  }
}

if (usesMacTitleBar && process.isMainFrame) {
  let lastZoomFactor: number | undefined;
  const syncWindowButtons = () => {
    const zoomFactor = webFrame.getZoomFactor();
    if (zoomFactor === lastZoomFactor) return;
    lastZoomFactor = zoomFactor;
    document.documentElement.style.setProperty('--app-page-zoom', String(zoomFactor));
    ipcRenderer.send('window:page-zoom-changed');
  };
  window.addEventListener('DOMContentLoaded', syncWindowButtons, { once: true });
  window.addEventListener('resize', syncWindowButtons);
}

function createDatabaseClient(tree: Record<string, any> = operations): any {
  return Object.fromEntries(Object.entries(tree).map(([key,value])=>[
    key, typeof value.run==='function'
      ? (payload:unknown)=>ipcRenderer.invoke(value.channel,payload)
      : createDatabaseClient(value)
  ]));
}

// Disposable packaged smoke profiles emulate an old installation before Angular starts.
const smokeSeed=process.argv.find(value=>value.startsWith('--storage-smoke-legacy='));
if(smokeSeed) {
  const legacy=JSON.parse(decodeURIComponent(smokeSeed.slice('--storage-smoke-legacy='.length)));
  for(const [key,value] of Object.entries(legacy)) localStorage.setItem(key,value);
}

// Expose APIs to the renderer process in a controlled way
contextBridge.exposeInMainWorld('electronAPI', {
  usesMacTitleBar,
  database: createDatabaseClient(),
  calculateForecast: (payload: { data: number[]; monthsToPredict: number }) =>
    ipcRenderer.invoke('forecast:calculate', payload),
  restartApp: () => ipcRenderer.invoke('application:restart'),
  readMonthClipboard: () => ipcRenderer.invoke('month-clipboard:read'),
  writeMonthClipboard: text => ipcRenderer.invoke('month-clipboard:write', text),
  onDrivePreparePull: (callback: (id: string) => void) => {
    const listener = (_event: unknown, id: string) => callback(id);
    ipcRenderer.on('drive:prepare-pull', listener);
    return () => { ipcRenderer.removeListener('drive:prepare-pull', listener); };
  },
  onDriveNeedsAttention: (callback: (phase: string) => void) => {
    const listener = (_event: unknown, phase: string) => callback(phase);
    ipcRenderer.on('drive:needs-attention', listener);
    return () => { ipcRenderer.removeListener('drive:needs-attention', listener); };
  },
  onDriveRestored: (callback: (id: string) => void) => {
    const listener = (_event: unknown, id: string) => callback(id);
    ipcRenderer.on('drive:restored', listener);
    return () => { ipcRenderer.removeListener('drive:restored', listener); };
  },
  onUpdateAvailable: (callback) => ipcRenderer.on('update_available', callback),
  onUpdateDownloaded: (callback) => ipcRenderer.on('update_downloaded', callback),
});
