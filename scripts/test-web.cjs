const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { buildSync } = require('esbuild');

const output = mkdtempSync(resolve('.web-test-'));
try {
  const test = join(output, 'server.test.cjs');
  buildSync({
    entryPoints: ['tests/web/server.test.js'], outfile: test,
    bundle: true, packages: 'external', platform: 'node', format: 'cjs', target: 'node24',
  });
  const result = spawnSync(process.execPath, ['--test', test], {
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(output, { recursive: true, force: true });
}
