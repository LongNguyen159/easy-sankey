const { registerDatabaseApi } = require('./electron/ipc');
const { app, BrowserWindow, clipboard, ipcMain, crashReporter } = require('electron');
const { screen, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const { version, enableDevTools } = require('./package.json');
const path = require('path');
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
function logDiagnostic(event, details = {}) {
  const line = `${new Date().toISOString()} ${event} ${JSON.stringify(details)}\n`;
  console.error(line.trimEnd());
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
  return predict(payload).body;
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

  win.webContents.on('render-process-gone', (_event, details) => {
    logDiagnostic('render-process-gone', details);
  });
  win.webContents.on('unresponsive', () => logDiagnostic('renderer-unresponsive'));
  win.webContents.on('responsive', () => logDiagnostic('renderer-responsive'));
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
  try {
    databaseApi = registerDatabaseApi({ app, ipcMain, getWindow: () => win, developmentURL });
  } catch (error) {
    console.error('Database could not be opened', error);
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
