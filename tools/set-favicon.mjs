// Заменяет JPEG-иконку на SVG + PNG во всех страницах. Идемпотентно.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || '.';
const ICON_OLD = '<link rel="icon" href="img/favicon.jpg">';
const ICON_NEW = '<link rel="icon" href="img/favicon.svg" type="image/svg+xml">\n  <link rel="icon" href="img/favicon-32.png" sizes="32x32" type="image/png">';
const APPLE_OLD = '<link rel="apple-touch-icon" href="img/favicon.jpg">';
const APPLE_NEW = '<link rel="apple-touch-icon" href="img/favicon-180.png">';

let n = 0;
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.html'))) {
  const p = path.join(dir, file);
  const before = fs.readFileSync(p, 'utf8');
  let html = before.split(ICON_OLD).join(ICON_NEW).split(APPLE_OLD).join(APPLE_NEW);
  if (html !== before) { fs.writeFileSync(p, html); console.log('updated:', file); n++; }
}
console.log('файлов изменено:', n);
