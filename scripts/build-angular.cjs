const { spawnSync } = require('node:child_process');

const whatsNewFlag = process.argv.slice(2).findLast(arg => arg === '--show-whats-new' || arg === '--no-show-whats-new');
const showWhatsNew = whatsNewFlag
  ? whatsNewFlag === '--show-whats-new'
  : process.env.SHOW_WHATS_NEW !== 'false';
const result = spawnSync(process.execPath, [
  require.resolve('@angular/cli/bin/ng.js'),
  'build',
  '--define', `SHOW_WHATS_NEW=${showWhatsNew}`,
], { stdio: 'inherit' });

if (result.error) throw result.error;
if (result.status !== 0) process.exitCode = result.status ?? 1;
