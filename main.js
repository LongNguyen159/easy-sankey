const { registerDatabaseApi } = require('./electron/ipc');
const { app, BrowserWindow, clipboard, ipcMain, crashReporter } = require('electron');
const { screen, dialog, powerMonitor } = require('electron');
const { autoUpdater } = require('electron-updater');
const { version, enableDevTools } = require('./package.json');
const path = require('path');
const { performance } = require('node:perf_hooks');
const development = !app.isPackaged;
const liveDevelopment = development && process.argv.includes('--dev');
const developmentURL = liveDevelopment ? 'http://127.0.0.1:4200/' : undefined;
const storageSmoke = process.argv.includes('--storage-smoke-test');
if (storageSmoke) {
  if (!process.env.EASY_SANKEY_SMOKE_PROFILE) throw new Error('Smoke tests require an isolated profile');
  require('node:fs').mkdirSync(process.env.EASY_SANKEY_SMOKE_PROFILE, { recursive: true });
  app.setPath('userData', process.env.EASY_SANKEY_SMOKE_PROFILE);
}

if (development && !storageSmoke) {
  const localData=path.join(app.getAppPath(), '.local');
  require('node:fs').mkdirSync(localData,{recursive:true});
  app.setPath('userData',localData);
  console.log(`Development database: ${path.join(localData,'finance.sqlite')}`);
}

// Keep diagnostics outside the renderer: DevTools disappears with a crashed page.
const diagnosticPath = path.join(app.getPath('userData'), 'electron-diagnostics.log');
function logDiagnostic(event, details = {}, fileOnly = false) {
  const line = `${new Date().toISOString()} ${event} ${JSON.stringify({ ...details, mainPid: process.pid })}\n`;
  if (!fileOnly) console.error(line.trimEnd());
  try {
    const fs = require('node:fs');
    fs.mkdirSync(path.dirname(diagnosticPath), { recursive: true });
    // Bound the log so repeated failures cannot fill the user's disk.
    if (fs.existsSync(diagnosticPath) && fs.statSync(diagnosticPath).size > 5 * 1024 * 1024) {
      fs.renameSync(diagnosticPath, `${diagnosticPath}.previous`);
    }
    fs.appendFileSync(diagnosticPath, line);
  } catch (error) {
    console.error('Could not write Electron diagnostics:', error.message);
  }
}
console.log(`Electron diagnostics: ${diagnosticPath}`);
// Start before creating any renderer so intermittent native crashes leave a dump.
const crashDumpPath = path.join(app.getPath('userData'), 'crash-dumps');
try {
  require('node:fs').mkdirSync(crashDumpPath, { recursive: true });
  app.setPath('crashDumps', crashDumpPath);
  crashReporter.start({ uploadToServer: false });
  logDiagnostic('crash-reporter-ready', { crashDumpPath, uploadToServer: false });
} catch (error) {
  logDiagnostic('crash-reporter-failed', { message: error.message });
}
logDiagnostic('app-start', {
  appVersion: version,
  electronVersion: process.versions.electron,
  chromeVersion: process.versions.chrome,
  platform: process.platform,
  arch: process.arch,
  liveDevelopment,
});
process.on('uncaughtExceptionMonitor', error => {
  logDiagnostic('main-process-exception', { message: error.message, stack: error.stack });
});
app.on('child-process-gone', (_event, details) => logDiagnostic('child-process-gone', details));
app.on('quit', (_event, exitCode) => logDiagnostic('app-quit', { exitCode }));

function logSlowOperation(operation, startedAt) {
  const durationMs = Math.round(performance.now() - startedAt);
  if (durationMs >= 1000) logDiagnostic('slow-operation', { operation, durationMs });
}

function monitorMainLoop() {
  const intervalMs = 1000;
  let lastTick = performance.now();
  powerMonitor.on('resume', () => { lastTick = performance.now(); });
  setInterval(() => {
    const now = performance.now();
    const delayMs = Math.round(now - lastTick - intervalMs);
    lastTick = now;
    if (delayMs >= intervalMs) logDiagnostic('main-event-loop-stalled', { delayMs });
  }, intervalMs).unref();
}

if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if(win) { if(win.isMinimized()) win.restore(); win.focus(); } });


const smokeLegacySeed=storageSmoke && !require('node:fs').existsSync(path.join(app.getPath('userData'),'finance-relational.sqlite'));

const predict = require('./electron/predict');

//#region App Setup
/** Set up Electron App. */

let win;
const macWindowButtonInset = { x: 16, y: 24 };

function isAppWindowRequest(event) {
  return event.sender === win?.webContents
    && event.senderFrame === win.webContents.mainFrame
    && (developmentURL
      ? [developmentURL,new URL('index.html',developmentURL).href].includes(event.senderFrame?.url.split(/[?#]/)[0])
      : event.senderFrame?.url.startsWith('file:'));
}

ipcMain.handle('application:restart', event => {
  if(!isAppWindowRequest(event)) throw new Error('Unauthorized restart request');
  app.relaunch(); app.quit();
});

ipcMain.handle('forecast:calculate', (event, payload) => {
  if (!isAppWindowRequest(event)) throw new Error('Unauthorized forecast request');
  const startedAt = performance.now();
  try {
    return predict(payload).body;
  } finally {
    logSlowOperation('forecast:calculate', startedAt);
  }
});

ipcMain.handle('month-clipboard:read', event => {
  if (!isAppWindowRequest(event)) {
    throw new Error('Clipboard request from an unexpected window');
  }
  return clipboard.readText();
});

ipcMain.handle('month-clipboard:write', (event, text) => {
  if (!isAppWindowRequest(event) || typeof text !== 'string') {
    throw new Error('Invalid clipboard request');
  }
  clipboard.writeText(text);
});

if (process.platform === 'darwin') {
  ipcMain.on('window:page-zoom-changed', event => {
    if (!isAppWindowRequest(event)) return;
    const zoomFactor = event.sender.getZoomFactor();
    win.setWindowButtonPosition({
      x: Math.round(macWindowButtonInset.x * zoomFactor),
      y: Math.round(macWindowButtonInset.y * zoomFactor),
    });
  });
}

function createWindow() {
  // Create the browser window.
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width, height } = primaryDisplay.workAreaSize;
  win = new BrowserWindow({
    width: width,
    height: height,
    minWidth: 450,
    minHeight: 300,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: smokeLegacySeed ? ['--storage-smoke-legacy=' + encodeURIComponent(JSON.stringify({
        firstTime:'false',appVersion:version,selectedCurrency:'USD',budgetView:'list',
        monthlyData:JSON.stringify({'2024-01':{month:'2024-01',lastUpdated:'2024-01-15T12:00:00.000Z',
          rawInput:[{id:'income',type:'income',target:'Legacy salary',value:1000,lastEditedAt:1234},
            {id:'expense',type:'expense',target:'Legacy rent',source:'Housing@__system/category__',value:123.45}],
          sankeyData:{nodes:[],links:[]},pieData:[{name:'stale chart',value:999}],treeMapData:[],totalExpenses:999}})
      }))] : [],
      nodeIntegration: false,
      contextIsolation: true,
      devTools: development || enableDevTools === true,
    },
    ...(process.platform === 'darwin' && {
      titleBarStyle: 'hidden',
      trafficLightPosition: macWindowButtonInset,
    }),
    resizable: true,     // Allow resizing the window (optional)
  });

  monitorRenderer(win);
  win.webContents.on('preload-error', (_event, preloadPath, error) => {
    logDiagnostic('preload-error', { preloadPath, message: error.message, stack: error.stack });
  });
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, _url, isMainFrame) => {
    logDiagnostic('did-fail-load', { errorCode, errorDescription, isMainFrame });
  });

  // Load the Angular app (dist folder)
  const loading = developmentURL
    ? win.loadURL(developmentURL)
    : win.loadFile(path.join(app.getAppPath(), 'dist/easy-sankey/browser/index.html'));
  loading.catch(error => logDiagnostic('window-load-failed', { message: error.message }));

  if (development && !storageSmoke) {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  // Register a shortcut listener
  win.webContents.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown' &&
      input.key === 'r' &&
      (input.control || input.meta) // Detect Ctrl (Windows/Linux) or Cmd (macOS)
    ) {
      event.preventDefault(); // Prevent default reload
      // win.reload(); // Reload the Electron app
    }
  });

  win.on('closed', () => {
    win = null;
  });
}

function monitorRenderer(window) {
  const contents = window.webContents;
  const windowContext = { webContentsId: contents.id };
  let rendererPid;
  let unresponsiveSince;
  let sampleTimer;
  const browserInput = { pointerDowns: 0, keyDowns: 0 };
  let rendererInput = null;
  let windowState = null;
  let lastHeartbeat;
  let heartbeatMissing = false;
  let lastActivityReport = performance.now();
  const activityContext = () => ({
    ...windowContext,
    rendererPid,
    browserInput,
    rendererInput,
    windowState,
    focused: window.isFocused(),
    heartbeatAgeMs: lastHeartbeat === undefined ? undefined : Math.round(performance.now() - lastHeartbeat),
  });
  const resetHeartbeat = () => {
    lastHeartbeat = rendererPid === undefined ? undefined : performance.now();
    heartbeatMissing = false;
  };
  const heartbeatTimer = setInterval(() => {
    if (!window.isFocused() || lastHeartbeat === undefined) return;
    const now = performance.now();
    if (now - lastHeartbeat >= 18000 && !heartbeatMissing) {
      heartbeatMissing = true;
      logDiagnostic('renderer-heartbeat-missing', activityContext());
    }
    if (now - lastActivityReport >= 30000) {
      lastActivityReport = now;
      logDiagnostic('window-activity', activityContext(), true);
    }
  }, 5000);
  heartbeatTimer.unref();
  powerMonitor.on('resume', resetHeartbeat);
  for (const event of ['focus', 'blur']) {
    window.on(event, () => {
      logDiagnostic(`window-${event}`, activityContext(), true);
      resetHeartbeat();
    });
  }
  contents.on('before-mouse-event', (_event, input) => {
    if (input.type === 'mouseDown') browserInput.pointerDowns++;
  });
  contents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown') browserInput.keyDowns++;
  });
  contents.ipc.on('diagnostics:window-state', (event, state) => {
    if (event.senderFrame !== contents.mainFrame) return;
    windowState = {
      dragSurface: state?.dragSurface === true,
      searchFocused: state?.searchFocused === true,
      searchExpanded: state?.searchExpanded === true,
      overlayOpen: state?.overlayOpen === true,
    };
    logDiagnostic('window-input-state', activityContext(), true);
  });
  contents.ipc.on('diagnostics:renderer-heartbeat', (event, counts) => {
    if (event.senderFrame !== contents.mainFrame) return;
    const { pointerDowns, keyDowns } = counts || {};
    if (!Number.isSafeInteger(pointerDowns) || !Number.isSafeInteger(keyDowns)) return;
    rendererInput = { pointerDowns, keyDowns };
    if (heartbeatMissing) logDiagnostic('renderer-heartbeat-restored', activityContext());
    lastHeartbeat = performance.now();
    heartbeatMissing = false;
  });
  const hangContext = () => ({
    ...activityContext(),
    unresponsiveMs: unresponsiveSince === undefined
      ? undefined
      : Math.round(performance.now() - unresponsiveSince),
  });
  const logSnapshot = event => {
    const processes = app.getAppMetrics()
      .filter(({ pid, type }) => pid === process.pid || pid === rendererPid || type === 'GPU')
      .map(({ pid, type, cpu, memory }) => ({ pid, type, cpu, memory }));
    logDiagnostic(event, { ...hangContext(), processes });
  };
  const stopSampling = () => {
    clearInterval(sampleTimer);
    unresponsiveSince = undefined;
  };

  contents.on('did-finish-load', () => {
    rendererPid = contents.getOSProcessId();
    resetHeartbeat();
    rendererInput = null;
    browserInput.pointerDowns = 0;
    browserInput.keyDowns = 0;
    logDiagnostic('renderer-loaded', { ...windowContext, rendererPid });
  });
  contents.on('unresponsive', () => {
    if (unresponsiveSince !== undefined) return;
    rendererPid = contents.getOSProcessId();
    unresponsiveSince = performance.now();
    logSnapshot('renderer-unresponsive');
    sampleTimer = setInterval(() => logSnapshot('renderer-still-unresponsive'), 5000);
    sampleTimer.unref();
  });
  contents.on('responsive', () => {
    logSnapshot('renderer-responsive');
    stopSampling();
  });
  contents.on('render-process-gone', (_event, details) => {
    logDiagnostic('render-process-gone', { ...hangContext(), ...details });
    stopSampling();
    rendererPid = undefined;
    resetHeartbeat();
  });
  contents.once('destroyed', () => {
    stopSampling();
    clearInterval(heartbeatTimer);
    powerMonitor.removeListener('resume', resetHeartbeat);
  });
}

// Auto-update logic
function setupAutoUpdater() {
  autoUpdater.autoDownload = true;

  // Check for updates
  autoUpdater.checkForUpdatesAndNotify();


  // Notify the renderer process when an update is available
  autoUpdater.on('update-available', (info) => {
    win.webContents.send('update_available', info);

    const dialogOpts = {
      type: 'info',
      buttons: ['Restart', 'Later'],
      title: 'Application Update',
      detail:
        'A new version has been downloaded. Restart the application to apply the updates.'
    }

    dialog.showMessageBox(dialogOpts).then((returnValue) => {
      if (returnValue.response === 0) autoUpdater.quitAndInstall()
    })
  
  });

  // Notify the renderer process when an update is downloaded
  autoUpdater.on('update-downloaded', (info) => {
    win.webContents.send('update_downloaded', info);
  });

  // Handle errors
  autoUpdater.on('error', (err) => {
    console.error('Auto-Updater Error:', err);
  });
}




let databaseApi;
app.on('ready', () => {
  monitorMainLoop();
  try {
    databaseApi = registerDatabaseApi({ app, ipcMain, getWindow: () => win, developmentURL, logSlowOperation });
  } catch (error) {
    logDiagnostic('database-open-failed', { message: error.message, stack: error.stack });
    if (!storageSmoke) dialog.showErrorBox('Database could not be opened', error.message);
    app.quit();
    return;
  }
  createWindow();
  if (storageSmoke) {
    require('./tests/desktop/packaged-smoke').runSmoke(win, app).then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
  }
  // setupAutoUpdater();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || liveDevelopment) {
    app.quit();
  }
});

let shuttingDown = false;
app.on('will-quit', async event => {
  event.preventDefault();
  if (shuttingDown) return;
  shuttingDown = true;

  // Keep the IPC handlers available until Electron has closed the windows.
  try {
    await databaseApi?.close();
  } catch (error) {
    logDiagnostic('database-close-failed', { message: error.message });
  } finally {
    app.exit(0);
  }
});

app.on('activate', () => {
  if (win === null && !shuttingDown) {
    createWindow();
  }
});
//#endregion
