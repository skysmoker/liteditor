// Поднимает ?v= у изменённых CSS/JS, чтобы браузеры не держали старые файлы.
// Хеш считается от содержимого — тот же принцип, что был в проекте.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dir = process.argv[2] || '.';
// Картинки тоже версионируем: nginx отдаёт их с expires 30d, иначе
// обновлённая иллюстрация месяцами не доходит до вернувшихся посетителей.
const assets = [
  'styles.css', 'main.js', 'data.js', 'fonts.css',
  'img/why-standards.svg', 'img/why-publisher.svg', 'img/why-individual.svg',
  'img/hero.jpg', 'img/about.webp',
];
const hashOf = (f) => crypto.createHash('sha1').update(fs.readFileSync(path.join(dir, f))).digest('hex').slice(0, 8);

const versions = Object.fromEntries(assets.map((f) => [f, hashOf(f)]));
for (const [f, v] of Object.entries(versions)) console.log(f.padEnd(26), 'v=' + v);

let changed = 0;
for (const file of fs.readdirSync(dir).filter((x) => x.endsWith('.html'))) {
  const p = path.join(dir, file);
  let html = fs.readFileSync(p, 'utf8');
  const before = html;
  for (const [asset, v] of Object.entries(versions)) {
    const re = new RegExp(asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\?v=[0-9a-f]+)?', 'g');
    html = html.replace(re, asset + '?v=' + v);
  }
  if (html !== before) { fs.writeFileSync(p, html); changed++; }
}
console.log('файлов обновлено:', changed);
