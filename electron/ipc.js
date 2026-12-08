const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { performance } = require("node:perf_hooks");
const { openDatabase } = require("./database");
const { operations } = require("./api");
const { googleDrive } = require("./google-drive");
const { createDriveSync } = require("./drive-sync");
const { randomUUID } = require("node:crypto");
const { mkdirSync, writeFileSync, renameSync } = require("node:fs");

/** Register a closed set of operations; never expose SQL or arbitrary dispatch. */
function registerDatabaseApi({ app, ipcMain, getWindow, developmentURL, logSlowOperation }) {
  let state;
  let drive;
  let pendingPull;
  const channels = [];
  const expectedURL = pathToFileURL(
    join(app.getAppPath(), "dist/easy-sankey/browser/index.html"),
  ).href;
  if (
    developmentURL &&
    (app.isPackaged || developmentURL !== "http://127.0.0.1:4200/")
  )
    throw new Error("Invalid development renderer URL.");
  const allowedURLs = developmentURL
    ? [developmentURL, new URL("index.html", developmentURL).href]
    : [expectedURL, new URL(".", expectedURL).href];
  const context = {
    get state() {
      return state;
    },
    get drive() { return drive; },
    acknowledgeDrivePull(id, ready) {
      if (pendingPull?.id === id) pendingPull.finish(ready);
    },
    async exportFile() {
      const timestamp = new Date().toISOString().slice(0, 19).replace("T", "-at-").replace(/:/g, "-");
      const { canceled, filePath } =
        await require("electron").dialog.showSaveDialog(getWindow(), {
          defaultPath: `easy-sankey-backup-${timestamp}.json`,
          filters: [{ name: "JSON backup", extensions: ["json"] }],
        });
      if (canceled || !filePath) return false;
      const temporary = `${filePath}.tmp-${process.pid}`;
      writeFileSync(temporary, await state.exportBackup(), { mode: 0o600 });
      renameSync(temporary, filePath);
      return true;
    },
  };
  function flatten(tree) {
    return Object.values(tree).flatMap((value) =>
      typeof value.run === "function" ? [value] : flatten(value),
    );
  }
  function authorize(event) {
    const window = getWindow();
    const frame = event.senderFrame;
    if (
      !window ||
      event.sender !== window.webContents ||
      frame !== window.webContents.mainFrame ||
      !allowedURLs.includes(frame.url.split(/[?#]/)[0])
    ) {
      throw new Error("Unauthorized database request.");
    }
  }
  const directory = app.getPath("userData");
  const { dialog, safeStorage, shell } = require("electron");
  state = openDatabase(join(directory, "finance-relational.sqlite"), {
    onChange: () => drive?.changed(),
  });
  drive = createDriveSync({
    database: state.driveSync,
    drive: googleDrive({
      directory,
      safeStorage,
      openExternal: url => shell.openExternal(url),
      oauthFile: app.isPackaged ? undefined : join(app.getAppPath(), "google-oauth.json"),
    }),
    async confirmAccount(email) {
      const window = getWindow();
      if (!window || window.isDestroyed()) return false;
      const result = await dialog.showMessageBox(window, {
        type: "warning",
        title: "Switch Google accounts?",
        message: `Set up sync with ${email}?`,
        detail: "If this account has no Easy Sankey backup, your current data will be uploaded to it.",
        buttons: ["Cancel", "Set up sync"],
        defaultId: 0,
        cancelId: 0,
      });
      return result.response === 1;
    },
    saveRecovery(text) {
      const folder = join(directory, "drive-recovery");
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const file = join(folder, `before-drive-restore-${randomUUID()}.json`);
      const temporary = `${file}.tmp`;
      writeFileSync(temporary, text, { mode: 0o600, flush: true });
      renameSync(temporary, file);
    },
    async exportRemote(text, id) {
      const window = getWindow();
      if (!window || window.isDestroyed()) return;
      const { canceled, filePath } = await dialog.showSaveDialog(window, {
        defaultPath: `easy-sankey-drive-${id.replace(/[^a-zA-Z0-9-]/g, "")}.json`,
        filters: [{ name: "JSON backup", extensions: ["json"] }],
      });
      if (!canceled && filePath) {
        const temporary = `${filePath}.tmp-${randomUUID()}`;
        writeFileSync(temporary, text, { mode: 0o600 });
        renameSync(temporary, filePath);
      }
    },
    async preparePull() {
      const window = getWindow();
      if (!window || window.isDestroyed() || window.webContents.isLoading()) return false;
      const id = randomUUID();
      return new Promise(resolve => {
        const finish = ready => {
          clearTimeout(timeout);
          pendingPull = undefined;
          resolve(ready);
        };
        const timeout = setTimeout(() => finish(false), 4000);
        pendingPull = { id, finish };
        window.webContents.send("drive:prepare-pull", id);
      });
    },
    needsAttention(phase) {
      const window = getWindow();
      if (window && !window.isDestroyed()) window.webContents.send("drive:needs-attention", phase);
    },
    restored() {
      const window = getWindow();
      if (window && !window.isDestroyed()) window.webContents.send("drive:restored");
    },
  });
  const focused = (_event, window) => {
    if (window === getWindow()) drive.focused();
  };
  app.on("browser-window-focus", focused);
  drive.check();
  for (const operation of flatten(operations)) {
    const channel = operation.channel;
    ipcMain.handle(channel, async (event, payload) => {
      authorize(event);
      if (!operation.validate(payload))
        throw new Error(
          `VALIDATION: Invalid ${channel === "database:months:get" ? "month identifier" : "input for " + channel}.`,
        );
      const startedAt = performance.now();
      try {
        const result = await operation.run(context, payload);
        if (channel === "database:state:initialize") drive.check();
        return result;
      } finally {
        logSlowOperation?.(channel, startedAt);
      }
    });
    channels.push(channel);
  }
  let closed = false;
  return {
    async close() {
      if (closed) return;
      closed = true;
      for (const channel of channels) ipcMain.removeHandler(channel);
      app.removeListener("browser-window-focus", focused);
      pendingPull?.finish(false);
      await drive.close();
      return state.close();
    },
  };
}
module.exports = { registerDatabaseApi };
