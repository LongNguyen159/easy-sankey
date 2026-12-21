const { spawn } = require('node:child_process');
const { resolve } = require('node:path');
const { context } = require('esbuild');

const root = resolve(__dirname, '..');
const children = new Set();
let build;
let stopping = false;
let backend;
let backendEnv;

async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  await build?.dispose();
  process.exitCode = code;
}

function run(args, env = process.env) {
  const child = spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' });
  children.add(child);
  child.on('error', error => {
    console.error(error.message);
    void stop(1);
  });
  child.on('exit', code => {
    children.delete(child);
    if (!stopping && !child.restarting) void stop(code || 1);
  });
  return child;
}

function restartBackend() {
  if (!backend || stopping) return;
  const previous = backend;
  backend = undefined;
  previous.restarting = true;
  previous.once('exit', () => {
    if (!stopping) backend = run(['.web-dist/dev-server.cjs'], backendEnv);
  });
  previous.kill();
}

process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());

async function start() {
  build = await context({
    absWorkingDir: root,
    entryPoints: ['scripts/web-dev-api.cjs'],
    outfile: '.web-dist/dev-server.cjs',
    bundle: true,
    packages: 'external',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    sourcemap: true,
    plugins: [{
      name: 'restart-web-api',
      setup(builder) {
        builder.onEnd(result => {
          if (!result.errors.length) restartBackend();
        });
      },
    }],
  });
  await build.rebuild();
  await build.watch();
  if (stopping) return;

  const googleAuth = process.env.DEV_GOOGLE_AUTH === '1';
  backendEnv = {
    ...process.env,
    PUBLIC_ORIGIN: 'http://localhost:3030',
    PORT: '3031',
    HOST: '127.0.0.1',
    WRITER_STATE_DIR: googleAuth
      ? process.env.WRITER_STATE_DIR || resolve(root, '.writer-state-dev')
      : resolve(root, '.writer-state-dev/lan'),
  };
  backend = run(['.web-dist/dev-server.cjs'], backendEnv);
  const frontendHost = googleAuth ? '127.0.0.1' : process.env.DEV_HOST || '0.0.0.0';
  const frontendArgs = [require.resolve('@angular/cli/bin/ng.js'), 'serve', '--host', frontendHost,
    '--port', '3030', '--ssl=false', '--live-reload', '--proxy-config', 'scripts/web-dev-proxy.json'];
  if (!googleAuth) frontendArgs.push('--define', 'ALLOW_LAN_HTTP=true');
  run(frontendArgs);
}

start().catch(error => {
  console.error(error.message);
  void stop(1);
});
