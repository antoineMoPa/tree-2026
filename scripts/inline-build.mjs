// Inlines the built JS and CSS into dist/index.html so the page works from file:// as one file.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dist = new URL('../dist/', import.meta.url).pathname;
let html = readFileSync(join(dist, 'index.html'), 'utf8');
html = html.replace(/<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>/, (_, file) => {
  const code = readFileSync(join(dist, file), 'utf8').replace(/<\/script/g, '<\\/script');
  return `<script type="module">${code}</script>`;
});
// Stylesheet (greeting card + fonts, already inlined as data URIs by Vite).
html = html.replace(/<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">/, (_, file) =>
  `<style>${readFileSync(join(dist, file), 'utf8')}</style>`);
writeFileSync(join(dist, 'christmas-tree.html'), html);
console.log('wrote dist/christmas-tree.html', (html.length / 1024).toFixed(0), 'KiB');
