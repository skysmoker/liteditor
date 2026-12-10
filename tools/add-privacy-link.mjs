// Вставляет ссылку на политику в подвал всех страниц. Идемпотентно.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || '.';
const LINK = '<a href="privacy.html">Политика конфиденциальности</a>';
let changed = 0;

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.html'))) {
  const p = path.join(dir, file);
  let html = fs.readFileSync(p, 'utf8');
  if (html.includes('href="privacy.html"') && /footer-nav[\s\S]*privacy\.html/.test(html)) continue;

  const start = html.indexOf('<nav class="footer-nav"');
  if (start === -1) { console.log('skip (no footer nav):', file); continue; }
  const end = html.indexOf('</nav>', start);
  if (end === -1) { console.log('skip (unclosed nav):', file); continue; }

  const block = html.slice(start, end);
  html = html.slice(0, end) + '\n        ' + LINK + '\n      ' + html.slice(end);
  fs.writeFileSync(p, html);
  console.log('updated:', file);
  changed++;
}
console.log('файлов изменено:', changed);
