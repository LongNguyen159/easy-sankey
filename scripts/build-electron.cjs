const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

let driveOAuth = null;
if (process.argv.includes('--bundle-drive-oauth')) {
  const file = process.env.EASY_SANKEY_GOOGLE_OAUTH_FILE ||
    resolve(__dirname, '..', 'google-oauth.json');
  try {
    const { client_id, client_secret } = JSON.parse(readFileSync(file, 'utf8')).installed;
    if (typeof client_id !== 'string' || !client_id.trim() ||
        typeof client_secret !== 'string' || !client_secret.trim()) throw new Error();
    driveOAuth = { client_id, client_secret };
  } catch {
    console.error(`Cannot bundle Google Drive OAuth from "${file}". Place a valid Desktop app OAuth JSON at the repository root as google-oauth.json, or set EASY_SANKEY_GOOGLE_OAUTH_FILE.`);
    process.exit(1);
  }
}

const {spawnSync}=require('node:child_process');
const generated=spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'generate'],{stdio:'inherit'});
if(generated.error)throw generated.error;
if(generated.status!==0)process.exit(generated.status??1);
const {buildSync}=require('esbuild');
const options={bundle:true,packages:'external',platform:'node',format:'cjs',target:'node24',logLevel:'warning'};
buildSync({...options,entryPoints:{main:'electron/main.js',preload:'electron/preload.ts'},outdir:'.electron-dist',outExtension:{'.js':'.cjs'},define:{BUNDLED_DRIVE_OAUTH:JSON.stringify(driveOAuth), BUNDLED_WRITER_ORIGIN:JSON.stringify(process.env.EASY_SANKEY_WRITER_ORIGIN || null)}});
