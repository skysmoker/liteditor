// Приём заявок с сайта. Без зависимостей: node:http + node:sqlite + fetch.
// Запуск: node lead.mjs   (порт из LEAD_PORT, по умолчанию 3100)
//
// Заявка всегда пишется в SQLite и, если задан бот, дублируется в Telegram.
// Сбой Telegram не теряет заявку — она остаётся в базе.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.LEAD_PORT || 3100);
const HOST = process.env.LEAD_HOST || '127.0.0.1';
const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT = process.env.TELEGRAM_CHAT_ID || '';
const MAX_BODY = 16 * 1024;

// --- хранилище -------------------------------------------------------------
fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
const db = new DatabaseSync(path.join(__dirname, 'data', 'leads.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    name TEXT NOT NULL,
    contact TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    delivered INTEGER NOT NULL DEFAULT 0,
    delivery_error TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS leads_created ON leads(created_at DESC);
`);
// Миграция: колонка «обработана» появилась позже, на существующей базе
// её нужно добавить, не теряя заявки.
{
  const cols = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  if (!cols.includes('handled')) db.exec('ALTER TABLE leads ADD COLUMN handled INTEGER NOT NULL DEFAULT 0');
}

const insertLead = db.prepare(
  `INSERT INTO leads(created_at, name, contact, message, ip, user_agent, delivered, delivery_error)
   VALUES(?, ?, ?, ?, ?, ?, ?, ?)`
);

// --- антиспам: не более 5 заявок за 10 минут с одного адреса ---------------
const hits = new Map();
const WINDOW = 10 * 60 * 1000;
const LIMIT = 5;
function tooMany(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW);
  hits.set(ip, list);
  return list.length >= LIMIT;
}
function markHit(ip) {
  const list = hits.get(ip) || [];
  list.push(Date.now());
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear(); // страховка от роста памяти
}

// --- доставка в Telegram ---------------------------------------------------
async function sendTelegram(lead) {
  if (!TOKEN || !CHAT) return { ok: false, error: 'telegram не настроен' };
  const text = [
    'Новая заявка с сайта',
    '',
    'Имя: ' + lead.name,
    'Контакт: ' + lead.contact,
    lead.message ? 'Задача: ' + lead.message : '',
    '',
    'IP: ' + lead.ip,
  ].filter(Boolean).join('\n');
  try {
    const res = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: CHAT, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) return { ok: false, error: 'telegram: ' + (data.description || res.status) };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'telegram: ' + (e.message || 'network') };
  }
}

// --- http ------------------------------------------------------------------
const json = (res, code, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
};

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);

// --- страница заявок для редактора -----------------------------------------
// Доступ закрыт Basic Auth на уровне nginx; сервис о паролях ничего не знает
// и слушает только 127.0.0.1, поэтому снаружи до него не достучаться.
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmtDate = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return escHtml(iso);
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

async function readBody(req, limit = MAX_BODY) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw new Error('too large');
  }
  return raw;
}

function leadsPage(rows) {
  const pending = rows.filter((r) => !r.handled).length;
  const body = rows.map((r) => `
      <tr class="${r.handled ? 'done' : 'new'}">
        <td class="when">${fmtDate(r.created_at)}</td>
        <td class="who"><b>${escHtml(r.name)}</b><span>${escHtml(r.contact)}</span></td>
        <td class="msg">${escHtml(r.message) || '<i>без описания</i>'}</td>
        <td class="flags">
          ${r.delivered ? '<span class="pill ok">в Telegram</span>' : '<span class="pill warn" title="' + escHtml(r.delivery_error) + '">только в базе</span>'}
        </td>
        <td class="act">
          <form method="post" action="leads/handled">
            <input type="hidden" name="id" value="${r.id}">
            <input type="hidden" name="value" value="${r.handled ? 0 : 1}">
            <button type="submit">${r.handled ? 'Вернуть в работу' : 'Отметить обработанной'}</button>
          </form>
        </td>
      </tr>`).join('');

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Заявки — ${rows.length}</title>
<style>
  :root { --ink:#2b1b12; --cream:#f3ece0; --paper:#fffdf8; --line:#ddd0ba; --accent:#b8862b; --green:#2f5c46; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--cream); color:var(--ink); font:15px/1.5 Georgia, 'Times New Roman', serif; }
  header { display:flex; flex-wrap:wrap; gap:1rem; align-items:baseline; justify-content:space-between;
           padding:1.4rem clamp(1rem,4vw,2.4rem); border-bottom:1px solid var(--line); background:var(--paper); }
  h1 { margin:0; font-size:1.4rem; font-weight:600; letter-spacing:-.02em; }
  .count { font-size:.95rem; color:#6b5744; }
  .count b { color:var(--accent); }
  a.csv { color:var(--accent); font-size:.9rem; }
  main { padding:1.2rem clamp(.6rem,3vw,2.4rem) 3rem; overflow-x:auto; }
  table { width:100%; border-collapse:collapse; background:var(--paper); border:1px solid var(--line); border-radius:12px; overflow:hidden; }
  th { text-align:left; font-size:.74rem; letter-spacing:.09em; text-transform:uppercase; color:#8a7360; font-weight:600;
       padding:.8rem .9rem; border-bottom:1px solid var(--line); white-space:nowrap; }
  td { padding:.9rem; border-bottom:1px solid #f0e7d8; vertical-align:top; font-size:.92rem; }
  tr:last-child td { border-bottom:0; }
  tr.done td { opacity:.55; }
  tr.new td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
  .when { white-space:nowrap; color:#6b5744; font-size:.85rem; }
  .who b { display:block; }
  .who span { color:#8a7360; font-size:.85rem; }
  .msg { max-width:46ch; }
  .pill { display:inline-block; padding:.15rem .55rem; border-radius:999px; font-size:.74rem; white-space:nowrap; }
  .pill.ok { background:#e8f1ec; color:var(--green); }
  .pill.warn { background:#f7ecd7; color:#8a5f16; }
  button { font:inherit; font-size:.82rem; padding:.4rem .7rem; border-radius:8px; cursor:pointer;
           border:1px solid var(--line); background:var(--paper); color:var(--ink); white-space:nowrap; }
  button:hover { border-color:var(--accent); color:var(--accent); }
  .empty { padding:3rem 1rem; text-align:center; color:#8a7360; }
</style></head><body>
<header>
  <div>
    <h1>Заявки с сайта</h1>
    <p class="count">Всего: ${rows.length} · не обработано: <b>${pending}</b></p>
  </div>
  <a class="csv" href="leads.csv">Скачать CSV</a>
</header>
<main>
  ${rows.length ? `<table>
    <thead><tr><th>Дата</th><th>Кто</th><th>О рукописи</th><th>Доставка</th><th></th></tr></thead>
    <tbody>${body}</tbody>
  </table>` : '<p class="empty">Заявок пока нет.</p>'}
</main></body></html>`;
}

function leadsCsv(rows) {
  const cell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const head = ['id', 'дата', 'имя', 'контакт', 'сообщение', 'ip', 'в Telegram', 'обработана'];
  const lines = rows.map((r) => [
    r.id, r.created_at, r.name, r.contact, r.message, r.ip,
    r.delivered ? 'да' : 'нет', r.handled ? 'да' : 'нет',
  ].map(cell).join(';'));
  // BOM: без него Excel открывает кириллицу кракозябрами
  return '\uFEFF' + [head.map(cell).join(';'), ...lines].join('\r\n');
}


const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true });

  // Страница заявок. Все ссылки относительные: сервис не знает, под каким
  // префиксом его проксирует nginx (/liteditor/leads).
  if (req.method === 'GET' && url.pathname === '/leads') {
    const rows = db.prepare('SELECT * FROM leads ORDER BY handled ASC, id DESC LIMIT 500').all();
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(leadsPage(rows));
  }

  if (req.method === 'GET' && url.pathname === '/leads.csv') {
    const rows = db.prepare('SELECT * FROM leads ORDER BY id DESC').all();
    res.writeHead(200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="zayavki.csv"',
      'cache-control': 'no-store',
    });
    return res.end(leadsCsv(rows));
  }

  if (req.method === 'POST' && url.pathname === '/leads/handled') {
    // Basic Auth браузер подставляет сам, поэтому чужой Origin отсекаем:
    // иначе сторонняя страница могла бы дёргать этот адрес от вашего имени.
    const origin = req.headers.origin || '';
    const host = req.headers.host || '';
    if (origin && !origin.endsWith(host)) return json(res, 403, { ok: false, error: 'forbidden' });

    let raw = '';
    try { raw = await readBody(req, 4096); } catch { return json(res, 413, { ok: false }); }
    const form = new URLSearchParams(raw);
    const id = Number(form.get('id'));
    const value = form.get('value') === '1' ? 1 : 0;
    if (Number.isInteger(id) && id > 0) db.prepare('UPDATE leads SET handled = ? WHERE id = ?').run(value, id);
    res.writeHead(303, { location: '../leads', 'cache-control': 'no-store' });
    return res.end();
  }

  if (url.pathname !== '/lead') return json(res, 404, { ok: false, error: 'not found' });
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method not allowed' });

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  if (tooMany(ip)) return json(res, 429, { ok: false, error: 'Слишком много заявок. Попробуйте позже.' });

  let raw = '';
  try {
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY) throw new Error('too large');
    }
  } catch {
    return json(res, 413, { ok: false, error: 'Слишком большое сообщение.' });
  }

  let body;
  try { body = JSON.parse(raw || '{}'); } catch { return json(res, 400, { ok: false, error: 'Некорректный запрос.' }); }

  // honeypot: скрытое поле, которое заполняют только боты.
  // Имя поля нарочно бессмысленное (hp): если назвать его company или website,
  // автозаполнение браузера подставит туда данные, и живая заявка будет молча
  // отброшена как спам. Случай пишем в журнал, чтобы это было видно.
  if (clean(body.hp, 200)) {
    console.log('honeypot hit from', ip);
    return json(res, 200, { ok: true });
  }

  const lead = {
    name: clean(body.name, 120),
    contact: clean(body.contact, 200),
    message: clean(body.message, 4000),
    ip,
    userAgent: clean(req.headers['user-agent'], 400),
  };
  if (lead.name.length < 2) return json(res, 400, { ok: false, error: 'Укажите имя.' });
  if (lead.contact.length < 3) return json(res, 400, { ok: false, error: 'Укажите контакт для связи.' });

  markHit(ip);
  const delivery = await sendTelegram(lead);
  insertLead.run(
    new Date().toISOString(), lead.name, lead.contact, lead.message,
    lead.ip, lead.userAgent, delivery.ok ? 1 : 0, delivery.ok ? '' : delivery.error
  );

  if (!delivery.ok) console.error('lead saved, delivery failed:', delivery.error);
  return json(res, 200, { ok: true });
});

server.listen(PORT, HOST, () => console.log(`lead api on http://${HOST}:${PORT}`));

function shutdown(sig) {
  console.log(sig + ' received, shutting down');
  server.close(() => { try { db.close(); } catch {} process.exit(0); });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
