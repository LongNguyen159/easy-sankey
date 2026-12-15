const { randomUUID } = require('node:crypto');
const { readFile, rename, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { createServer, production } = require('../web/server');

function createLanApi({ origin, journal }) {
  const backupPath = join(journal, 'lan-backup.json');

  async function readBackup() {
    try {
      return JSON.parse(await readFile(backupPath, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  const localDrive = {
    async list() {
      const backup = await readBackup();
      return backup ? [backup.metadata] : [];
    },
    async find(_credential, fileId) {
      const backup = await readBackup();
      if (backup?.metadata.fileId === fileId) return backup.metadata;
      return null;
    },
    async download(_credential, fileId) {
      const backup = await readBackup();
      if (backup?.metadata.fileId !== fileId) throw new Error('Development backup is missing.');
      return backup.text;
    },
    async reserveId() {
      return randomUUID();
    },
    async upload(_credential, { text, ...snapshot }) {
      const metadata = { ...snapshot, version: '2', createdTime: new Date().toISOString(), name: 'Development backup' };
      const temporary = backupPath + '.tmp';
      await writeFile(temporary, JSON.stringify({ metadata, text }), { mode: 0o600, flush: true });
      await rename(temporary, backupPath);
    },
  };

  return createServer({
    origin,
    journal,
    developmentAccount: { accountId: 'lan-development', email: 'Development workspace' },
    driveFor: () => localDrive,
    canWrite: () => true,
  });
}

if (require.main === module) {
  const app = process.env.DEV_GOOGLE_AUTH === '1' ? production(process.env) : createLanApi({
    origin: process.env.PUBLIC_ORIGIN,
    journal: process.env.WRITER_STATE_DIR,
  });
  const listener = app.server.listen(Number(process.env.PORT), process.env.HOST);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => listener.close(() => void app.close()));
  }
}

module.exports = { createLanApi };
