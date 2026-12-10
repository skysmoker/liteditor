# Сайт liteditor — установка и обновление

**Сервер:** 195.170.163.170 · **SSH-порт:** 5232 · **Пользователь:** skysmoker (нужен `sudo`)
**Адрес сайта:** http://195.170.163.170/liteditor/

Сайт статический: HTML + CSS + JS + локальные изображения и шрифты. Бэкенда нет,
поэтому **после обновления файлов перезагружать nginx не нужно** — он отдаёт файлы
с диска напрямую.

---

## 1. Обновить файлы сайта

С локальной машины (Windows PowerShell):

```powershell
cd "C:\Users\Admin\Documents\Проект по умолчанию\site-dump"
scp -P 5232 liteditor-vps.zip skysmoker@195.170.163.170:/tmp/
```

На сервере:

```bash
sudo mkdir -p /var/www/liteditor
sudo unzip -o /tmp/liteditor-vps.zip -d /var/www/liteditor
sudo chown -R www-data:www-data /var/www/liteditor
sudo find /var/www/liteditor -type d -exec chmod 755 {} \;
sudo find /var/www/liteditor -type f -exec chmod 644 {} \;
```

Всё. Изменения видны сразу: `http://195.170.163.170/liteditor/`

> В архиве файлы лежат **в корне** — распаковывайте прямо в `/var/www/liteditor`.

---

## 2. Кэш браузера и версионирование файлов

CSS, JS и шрифты отдаются с кэшем на 30 дней (шрифты — на год). Чтобы после
обновления посетители не видели старый дизайн, ссылки на `styles.css`, `main.js`,
`data.js` и `fonts.css` содержат версию:

```html
<link rel="stylesheet" href="styles.css?v=236b3349">
<script src="main.js?v=052c919a" defer></script>
```

Номер версии — это первые 8 символов MD5 файла. После правки `styles.css`,
`main.js`, `data.js` или `fonts.css` версии нужно пересчитать:

```powershell
cd "C:\Users\Admin\Documents\Проект по умолчанию\site-dump"
python version_assets.py
```

Скрипт обновит ссылки во всех `.html`. Старые версии файлов при этом остаются
в кэше браузеров, но уже никем не запрашиваются.

Если версионирование не используется (ручная правка), жёсткое обновление в
браузере — `Ctrl+F5`.

---

## 3. Конфиг nginx

Сайт подключён как набор `location /liteditor/` **внутри существующего блока
`studio-landing`** (`/etc/nginx/sites-available/studio-landing`), который слушает
порт 80 как `default_server`. Отдельный файл `nginx.conf` в архиве — справочный:
он показывает нужные директивы, но отдельным сервером не подключается, иначе
возникнет конфликт за `default_server`.

Ключевые директивы, которые должны присутствовать в блоке `server`:

```nginx
# без слэша -> со слэшем
location = /liteditor {
    return 301 /liteditor/;
}

# статика сайта (alias + try_files — корректная форма для nginx)
location /liteditor/ {
    alias /var/www/liteditor/;
    index index.html;
    try_files $uri $uri/ /liteditor/404.html;
    error_page 404 /liteditor/404.html;
}

# robots.txt и sitemap.xml
location = /robots.txt  { alias /var/www/liteditor/robots.txt;  access_log off; }
location = /sitemap.xml { alias /var/www/liteditor/sitemap.xml; access_log off; }

# кэш картинок, CSS, JS (capture-группа обязательна для alias в regex-локации)
location ~* ^/liteditor/(.+\.(?:jpg|jpeg|png|webp|gif|svg|css|js|woff2?))$ {
    alias /var/www/liteditor/$1;
    expires 30d;
    access_log off;
}

# шрифты — долгий кэш
location ~* ^/liteditor/(fonts/.+\.woff2)$ {
    alias /var/www/liteditor/$1;
    expires 365d;
    add_header Cache-Control "public, max-age=31536000, immutable";
    access_log off;
}
```

После **изменения конфига** (не файлов сайта) — проверить и перезагрузить:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

Проверка, что конфиг не сломал основной сайт:

```bash
curl -I http://127.0.0.1/
curl -I http://127.0.0.1/liteditor/
```

---

## 4. Проверка после обновления

```bash
curl -I  http://195.170.163.170/liteditor/
curl -s  http://195.170.163.170/liteditor/robots.txt
curl -s  http://195.170.163.170/liteditor/sitemap.xml | head
```

Открыть в браузере: **http://195.170.163.170/liteditor/**

---

## 5. После подключения домена и SSL

1. Заменить `http://195.170.163.170/liteditor` на `https://домен` в:
   - `canonical`, `og:url`, `og:image`, `twitter:image`, JSON-LD — во всех `.html`;
   - `sitemap.xml`, `robots.txt`.
2. Выпустить сертификат:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d домен -d www.домен
   ```
3. В Яндекс.Вебмастере и Google Search Console добавить сайт и указать `sitemap.xml`.

---

## 6. Что сделано для индексации

- `title` и `description` на каждой странице (уникальные);
- `canonical` на каждой странице;
- Open Graph + Twitter Card (превью в соцсетях и мессенджерах);
- JSON-LD: `ProfessionalService`, `WebSite`, `BreadcrumbList`;
- `sitemap.xml` с `lastmod`;
- `robots.txt` с правилами для Yandex и Googlebot + ссылка на sitemap;
- человекочитаемый `404.html` (`noindex, follow`);
- шрифты и изображения — локальные, без внешних CDN.
