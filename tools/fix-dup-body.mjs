// Разовая правка: убирает первый (ошибочно вложенный в page-head) экземпляр
// содержимого, оставляя корректный второй. Запуск: node tools/fix-dup-body.mjs
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || '.';
const MARK = '<!--BODY-->';
const CLOSE_RE = /\r?\n {6}<\/div>\r?\n {4}<\/section>/g;
let fixed = 0;

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.html'))) {
  const p = path.join(dir, file);
  let html = fs.readFileSync(p, 'utf8');
  const i = html.indexOf(MARK);
  if (i === -1) continue;

  CLOSE_RE.lastIndex = i;
  const m = CLOSE_RE.exec(html);
  if (!m) { console.log('skip (no page-head close):', file); continue; }

  const closeAt = m.index;
  const closeText = m[0];
  const firstCopy = html.slice(i + MARK.length, closeAt);
  const after = html.slice(closeAt + closeText.length);
  // применяем только если ниже действительно идёт повторное содержимое
  if (firstCopy.length < 40 || !after.trimStart().startsWith('<section')) {
    console.log('skip (no duplicate):', file);
    continue;
  }
  html = html.slice(0, i + MARK.length) + closeText + after;
  fs.writeFileSync(p, html);
  console.log('fixed:', file, '(удалено символов:', firstCopy.length + ')');
  fixed++;
}
console.log('исправлено файлов:', fixed);
