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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true });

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
