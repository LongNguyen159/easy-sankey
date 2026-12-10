const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');

const generated = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'generate'], { stdio: 'inherit' });
if (generated.error) throw generated.error;
if (generated.status !== 0) process.exit(generated.status ?? 1);
buildSync({
  entryPoints: ['web/server.js'], outfile: '.web-dist/server.cjs',
  bundle: true, packages: 'external', platform: 'node', format: 'cjs', target: 'node24',
});
require('./build-angular.cjs');
