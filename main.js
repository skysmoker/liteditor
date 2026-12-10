// Рендер данных и интерактив. Зависит от data.js (BOOKS, REVIEWS).

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const bookHTML = ([src, author, title, pub]) => `
  <li class="book">
    <figure class="book-figure">
      <img src="${src}" alt="Обложка книги «${esc(title)}» — ${esc(author)}" width="300" height="450" loading="lazy">
      <figcaption>${esc(author)}<b>${esc(title)}</b><span>${esc(pub)}</span></figcaption>
    </figure>
  </li>`;

const reviewHTML = ([src, name, role, paras]) => `
  <figure class="review">
    <blockquote class="review-quote">${paras.map((p) => `<p>${esc(p)}</p>`).join("")}</blockquote>
    <button class="review-more" type="button" hidden>Читать полностью</button>
    <figcaption class="review-author">
      <img src="${src}" alt="" width="48" height="48" loading="lazy">
      <div><div class="review-name">${esc(name)}</div><div class="review-role">${esc(role)}</div></div>
    </figcaption>
  </figure>`;

// Длинные цитаты обрезаны по высоте; кнопка появляется только если текст
// реально не влез — короткие отзывы остаются без лишнего интерфейса.
function setupReviewClamps() {
  document.querySelectorAll(".review").forEach((card) => {
    const quote = card.querySelector(".review-quote");
    const btn = card.querySelector(".review-more");
    if (!quote || !btn || btn.dataset.ready) return;
    btn.dataset.ready = "1";
    if (quote.scrollHeight - quote.clientHeight < 6) return;
    btn.hidden = false;
    btn.addEventListener("click", () => {
      const open = card.classList.toggle("is-open");
      btn.textContent = open ? "Свернуть" : "Читать полностью";
      btn.setAttribute("aria-expanded", String(open));
      if (!open) card.scrollIntoView({ block: "nearest" });
    });
  });
}

function mount(id, items, render, limit) {
  const el = document.getElementById(id);
  if (!el || !items) return;
  const list = limit ? items.slice(0, limit) : items;
  el.innerHTML = list.map(render).join("");
}

// главная: свёрнутый список (см. setupBooksToggle), страницы: полный список
mount("books", BOOKS, bookHTML);
mount("reviews-grid", REVIEWS, reviewHTML);
mount("reviews-preview", REVIEWS, reviewHTML);
setupReviewClamps();

// Главная: по умолчанию свёрнуто (полные ряды), кнопка раскрывает все 30 книг
(function setupBooksToggle() {
  const btn = document.getElementById("books-toggle");
  const el = document.getElementById("books");
  if (!btn || !el || !BOOKS) return;
  let expanded = false;

  // сколько книг показать в свёрнутом виде — кратно числу колонок, чтобы ряд был полным
  const previewCount = () => {
    const w = window.innerWidth;
    if (w <= 560) return 10;   // 2 колонки × 5 рядов
    if (w <= 860) return 12;   // 3 колонки × 4 ряда
    if (w <= 1024) return 15;  // 5 колонок × 3 ряда
    return 10;                 // 5 колонок × 2 ряда
  };

  const render = () => {
    const items = expanded ? BOOKS : BOOKS.slice(0, previewCount());
    el.innerHTML = items.map(bookHTML).join("");
    el.classList.toggle("is-expanded", expanded);
    btn.textContent = expanded ? "Свернуть" : "Показать все " + BOOKS.length + " проектов";
    btn.setAttribute("aria-expanded", String(expanded));
  };

  btn.addEventListener("click", () => {
    expanded = !expanded;
    render();
  });

  // при смене ширины перерисовываем только свёрнутое состояние
  let t;
  window.addEventListener("resize", () => {
    clearTimeout(t);
    t = setTimeout(() => { if (!expanded) render(); }, 150);
  });

  render();
})();

const yearEl = document.getElementById("year");
if (yearEl) yearEl.textContent = new Date().getFullYear();

// мобильное меню
const toggle = document.querySelector(".nav-toggle");
const nav = document.getElementById("primary-nav");
if (toggle && nav) {
  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Закрыть меню" : "Открыть меню");
  });
  nav.addEventListener("click", (e) => {
    if (e.target.closest("a")) {
      nav.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    }
  });
}

// кнопки «Обсудить» — подставляют услугу в форму
document.querySelectorAll("[data-service]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const msg = document.getElementById("message");
    if (msg) {
      msg.value = `Интересует услуга: ${btn.dataset.service}. `;
      msg.focus({ preventScroll: true });
    }
  });
});

// форма
const form = document.getElementById("contact-form");
const note = document.getElementById("form-note");
if (form) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    const contact = form.contact.value.trim();
    const message = form.message.value.trim();
    if (!name || !contact) {
      note.textContent = "Пожалуйста, заполните имя и контакт.";
      note.className = "form-note err";
      return;
    }

    const btn = form.querySelector('button[type="submit"]');
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Отправляем…"; }
    note.textContent = "";
    note.className = "form-note";

    try {
      const res = await fetch("api/lead", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, contact, message, hp: form.hp ? form.hp.value : "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok !== true) throw new Error(data.error || "Ошибка отправки");
      note.textContent = "Спасибо! Заявка получена — отвечу в течение рабочего дня.";
      note.className = "form-note ok";
      form.reset();
    } catch (err) {
      // заявка не ушла — предлагаем прямой канал, но не благодарим ложно
      note.innerHTML =
        "Не удалось отправить заявку. Напишите напрямую в " +
        '<a href="https://t.me/liteditor" target="_blank" rel="noopener">Telegram</a> ' +
        "или попробуйте ещё раз.";
      note.className = "form-note err";
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = label; }
    }
  });
}
