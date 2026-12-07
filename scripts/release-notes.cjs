const { productName, publish } = require('../package.json').build;
const { version } = require('../package.json');
const { releaseNoteIntro, releaseNoteSections } = require('../src/app/pages/whats-new-page/release-notes.ts');

function imageUrl(src) {
  if (URL.canParse(src)) return new URL(src).href;

  const path = src.replace(/^\//, '').split('/').map(encodeURIComponent).join('/');
  return `https://github.com/${publish.owner}/${publish.repo}/blob/v${version}/src/${path}?raw=true`;
}

const blocks = [`## ${productName} ${version}`, releaseNoteIntro];
for (const { title, bullets, photo } of releaseNoteSections) {
  blocks.push(`### ${title}`, bullets.map(bullet => `- ${bullet}`).join('\n'));
  if (photo) {
    const alt = photo.alt.replace(/[\\[\]]/g, '\\$&');
    blocks.push(`![${alt}](<${imageUrl(photo.src)}>)`);
  }
}
process.stdout.write(`${blocks.join('\n\n')}\n`);
