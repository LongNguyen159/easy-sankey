const { spawnSync } = require('node:child_process');

const args = process.argv.slice(2);
if (args.includes('--x64') || args.includes('--universal')) {
  console.error('Mac builds support Apple Silicon (arm64) only.');
  process.exit(1);
}
const enableDevTools = args.includes('--devtools');
const buildArgs = args.filter(arg => arg === '--show-whats-new' || arg === '--no-show-whats-new');
const builderArgs = args.filter(arg => arg !== '--devtools' && !buildArgs.includes(arg));
if (!builderArgs.includes('--arm64')) builderArgs.push('--arm64');
if (!builderArgs.some(arg => arg === '--publish' || arg.startsWith('--publish='))) {
  builderArgs.push('--publish', 'never');
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) {
    console.error(result.error.message);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run(process.execPath, [require.resolve('./build.cjs'), '--bundle-drive-oauth', ...buildArgs]);
run(process.execPath, [
  require.resolve('electron-builder/cli.js'),
  '--mac',
  ...builderArgs,
  `--config.extraMetadata.enableDevTools=${enableDevTools}`,
]);
