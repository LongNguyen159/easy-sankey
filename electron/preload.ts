const { contextBridge, ipcRenderer, webFrame } = require('electron');

import {operations} from './api';

if (process.isMainFrame) {
  let pointerDowns = 0;
  let keyDowns = 0;
  let lastState = '';

  window.addEventListener('pointerdown', () => pointerDowns++, { capture: true });
  window.addEventListener('keydown', () => keyDowns++, { capture: true });

  const reportActivity = () => {
    const surface = document.querySelector('.mac-title-bar .app-navbar-drag-surface');
    const style = surface && getComputedStyle(surface);
    const state = {
      dragSurface: Boolean(style && style.display !== 'none'
        && style.getPropertyValue('-webkit-app-region') === 'drag'),
      searchFocused: Boolean(document.activeElement?.closest('app-navbar-search')),
      searchExpanded: Boolean(document.querySelector('app-navbar-search [aria-expanded="true"]')),
      overlayOpen: Boolean(document.querySelector(
        '.cdk-overlay-backdrop-showing, .cdk-overlay-pane :is([role="dialog"], [role="alertdialog"])',
      )),
    };
    const stateKey = JSON.stringify(state);
    if (stateKey === lastState) return;
    lastState = stateKey;
    ipcRenderer.send('diagnostics:window-state', state);
  };

  window.addEventListener('DOMContentLoaded', () => {
    // Sample after focus and overlay changes have been applied to the DOM.
    let activityFrame: number | undefined;
    const observer = new MutationObserver(() => {
      activityFrame ??= requestAnimationFrame(() => {
        activityFrame = undefined;
        reportActivity();
      });
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-expanded', 'class', 'role'],
    });
    document.addEventListener('focusin', reportActivity);
    document.addEventListener('focusout', () => queueMicrotask(reportActivity));
    reportActivity();
    window.setInterval(() => {
      ipcRenderer.send('diagnostics:renderer-heartbeat', { pointerDowns, keyDowns });
    }, 5000);
  }, { once: true });
}

if (process.platform === 'darwin' && process.isMainFrame) {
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
  usesMacTitleBar: process.platform === 'darwin',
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
  onDriveRestored: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('drive:restored', listener);
    return () => { ipcRenderer.removeListener('drive:restored', listener); };
  },
  onUpdateAvailable: (callback) => ipcRenderer.on('update_available', callback),
  onUpdateDownloaded: (callback) => ipcRenderer.on('update_downloaded', callback),
});
