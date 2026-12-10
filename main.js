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
    <figcaption class="review-author">
      <img src="${src}" alt="" width="48" height="48" loading="lazy">
      <div><div class="review-name">${esc(name)}</div><div class="review-role">${esc(role)}</div></div>
    </figcaption>
  </figure>`;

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
    return 12;                 // 6 колонок × 2 ряда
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
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    const contact = form.contact.value.trim();
    if (!name || !contact) {
      note.textContent = "Пожалуйста, заполните имя и контакт.";
      note.className = "form-note err";
      return;
    }
    note.textContent = "Спасибо! Чтобы ответ был быстрее — напишите нам в Telegram @liteditor.";
    note.className = "form-note ok";
    const text = encodeURIComponent(
      `Здравствуйте! Меня зовут ${name}. ${form.message.value.trim()}\nКонтакт: ${contact}`
    );
    window.open(`https://t.me/liteditor?text=${text}`, "_blank", "noopener");
    form.reset();
  });
}
