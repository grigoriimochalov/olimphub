'use strict';

const state = {
  data: [],
  query: '',
  profile: '',
  level: '',
};

const els = {
  cards: document.getElementById('cards'),
  empty: document.getElementById('empty'),
  count: document.getElementById('results-count'),
  updated: document.getElementById('data-updated'),
  search: document.getElementById('search'),
  profile: document.getElementById('filter-profile'),
  level: document.getElementById('filter-level'),
  reset: document.getElementById('reset'),
  emptyReset: document.getElementById('empty-reset'),
  modal: document.getElementById('modal'),
  modalPanel: document.querySelector('.modal__panel'),
  modalBackdrop: document.querySelector('.modal__backdrop'),
  modalContent: document.getElementById('modal-content'),
};

const ROMAN = { 1: 'I', 2: 'II', 3: 'III' };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function capitalize(value) {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function bestLevel(item) {
  return item.level ?? null;
}

function levelBadge(level) {
  if (level === 'vsosh' || level === 0) {
    return '<span class="level level--vsosh">ВсОШ</span>';
  }
  const n = Number(level);
  return `<span class="level level--${n}">${ROMAN[n]} уровень</span>`;
}

/* ---------- Фильтрация ---------- */

function matchesFilters(item) {
  if (state.level && !item.profiles.some((p) => String(p.level) === state.level)) {
    return false;
  }
  if (state.profile && !item.profiles.some((p) => p.profile.trim().toLowerCase() === state.profile)) {
    return false;
  }
  if (state.query) {
    const haystack = [
      item.name,
      item.organizer || '',
      ...item.profiles.map((p) => p.profile),
    ].join(' ').toLowerCase();
    if (!haystack.includes(state.query)) return false;
  }
  return true;
}

/* ---------- Карточки ---------- */

const CARD_TAGS_LIMIT = 3;

function renderCard(item) {
  const profiles = item.profiles.map((p) => p.profile);
  const shown = profiles.slice(0, CARD_TAGS_LIMIT);
  const rest = profiles.length - shown.length;
  const tags = shown
    .map((s) => `<span class="tag tag--profile">${escapeHtml(capitalize(s))}</span>`)
    .join('');

  return `
    <button type="button" class="card" data-id="${escapeHtml(item.id)}">
      <div class="card__top">
        <h2 class="card__name">${escapeHtml(item.name)}</h2>
        ${levelBadge(bestLevel(item))}
      </div>
      ${item.organizer ? `<p class="card__organizer">${escapeHtml(item.organizer)}</p>` : ''}
      <div class="card__meta">
        ${tags}
        ${rest > 0 ? `<span class="tag">ещё ${rest}</span>` : ''}
      </div>
    </button>`;
}

function render() {
  const filtered = state.data.filter(matchesFilters);
  els.cards.innerHTML = filtered.map(renderCard).join('');
  els.empty.hidden = filtered.length > 0;
  els.count.textContent = `Найдено олимпиад: ${filtered.length} из ${state.data.length}`;
  const hasFilters = state.query || state.profile || state.level;
  els.reset.hidden = !hasFilters;
}

function fillProfileFilter() {
  const profiles = [
    ...new Set(
      state.data.flatMap((o) => o.profiles.map((p) => p.profile.trim().toLowerCase()))
    ),
  ].sort((a, b) => a.localeCompare(b, 'ru'));
  for (const p of profiles) {
    const option = document.createElement('option');
    option.value = p;
    option.textContent = capitalize(p);
    els.profile.append(option);
  }
}

/* ---------- Пружина ----------
   Демпфирование 1.0 (без перелёта) — стандарт для интерфейсной анимации;
   response — скорость схождения к цели, а не фиксированная длительность. */

function springTo({ from, to, dampingRatio = 1, response = 0.32, velocity = 0, onUpdate, onRest }) {
  const omega = (2 * Math.PI) / response;
  let x = from;
  let v = velocity;
  let last = null;
  let raf;

  const step = (t) => {
    if (last === null) last = t;
    const dt = Math.min((t - last) / 1000, 1 / 30);
    last = t;
    const accel = -omega * omega * (x - to) - 2 * dampingRatio * omega * v;
    v += accel * dt;
    x += v * dt;
    onUpdate(x);
    if (Math.abs(x - to) < 0.0005 && Math.abs(v) < 0.001) {
      onUpdate(to);
      onRest?.();
      return;
    }
    raf = requestAnimationFrame(step);
  };

  raf = requestAnimationFrame(step);
  return {
    cancel: () => cancelAnimationFrame(raf),
    get value() { return x; },
    get velocity() { return v; },
  };
}

/* ---------- Модальное окно ---------- */

let modalSpring = null;
let modalOrigin = null; // точка, из которой «вырастает» окно

function applyModalProgress(p) {
  // p: 0 — свёрнуто в точку-карточку, 1 — полностью открыто
  const scale = 0.92 + 0.08 * p;
  els.modalBackdrop.style.opacity = p;
  els.modalPanel.style.opacity = Math.min(1, Math.max(0, (p - 0.25) / 0.75));
  els.modalPanel.style.transform = `scale(${scale})`;
  if (modalOrigin) {
    els.modalPanel.style.transformOrigin = `${modalOrigin.x}px ${modalOrigin.y}px`;
  }
}

function renderModal(item) {
  const rows = item.profiles
    .map(
      (p) => `
      <tr>
        <td>${escapeHtml(capitalize(p.profile))}</td>
        <td>${p.subjects ? escapeHtml(p.subjects) : '—'}</td>
        <td>${p.level ? `${ROMAN[p.level]}` : '—'}</td>
      </tr>`
    )
    .join('');

  els.modalContent.innerHTML = `
    <div class="modal__header">
      ${levelBadge(bestLevel(item))}
      <h2 id="modal-title">${escapeHtml(item.name)}</h2>
      ${item.organizer ? `<p class="modal__organizer">Организатор: ${escapeHtml(item.organizer)}</p>` : ''}
    </div>
    <section class="modal__section">
      <h3>Профили и уровни</h3>
      <table class="profiles">
        <thead>
          <tr><th>Профиль</th><th>Предметы перечня</th><th>Уровень</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
    ${item.description ? `
    <section class="modal__section">
      <h3>Об олимпиаде</h3>
      <p>${escapeHtml(item.description)}</p>
    </section>` : ''}
    ${item.registration ? `
    <section class="modal__section">
      <h3>Регистрация</h3>
      <p>${escapeHtml(item.registration)}</p>
    </section>` : ''}
    ${item.stages?.length ? `
    <section class="modal__section">
      <h3>Этапы</h3>
      <ul class="stages">
        ${item.stages.map((s) => `
        <li>
          <span>${escapeHtml(s.name)}</span>
          <span class="stage__dates">${escapeHtml(s.dates)}</span>
        </li>`).join('')}
      </ul>
    </section>` : ''}
    ${item.benefits ? `
    <section class="modal__section">
      <h3>Льготы при поступлении</h3>
      <p>${escapeHtml(item.benefits)}</p>
    </section>` : ''}
    ${item.website ? `
    <a class="modal__link" href="${escapeHtml(item.website)}" target="_blank" rel="noopener">
      Официальный сайт ↗
    </a>` : ''}`;
}

function animateModal(from, to, done) {
  modalSpring?.cancel();
  if (reducedMotion) {
    // Вместо движения — короткий кроссфейд
    applyModalProgress(to);
    done?.();
    return;
  }
  modalSpring = springTo({
    from,
    to,
    velocity: modalSpring?.velocity ?? 0,
    onUpdate: applyModalProgress,
    onRest: done,
  });
}

function openModal(id, cardEl) {
  const item = state.data.find((o) => o.id === id);
  if (!item) return;

  renderModal(item);
  els.modal.hidden = false;
  document.body.style.overflow = 'hidden';

  // Якорим появление к нажатой карточке: окно «вырастает» из её центра
  const cardRect = cardEl.getBoundingClientRect();
  const panelRect = els.modalPanel.getBoundingClientRect();
  modalOrigin = {
    x: cardRect.left + cardRect.width / 2 - panelRect.left,
    y: cardRect.top + cardRect.height / 2 - panelRect.top,
  };

  animateModal(modalSpring ? modalSpring.value : 0, 1, () => {
    els.modal.querySelector('.modal__close').focus();
  });
}

function closeModal() {
  animateModal(modalSpring ? modalSpring.value : 1, 0, () => {
    els.modal.hidden = true;
    document.body.style.overflow = '';
  });
}

/* ---------- События ---------- */

els.search.addEventListener('input', (e) => {
  state.query = e.target.value.trim().toLowerCase();
  render();
});
els.profile.addEventListener('change', (e) => {
  state.profile = e.target.value;
  render();
});
els.level.addEventListener('change', (e) => {
  state.level = e.target.value;
  render();
});

function resetFilters() {
  state.query = state.profile = state.level = '';
  els.search.value = '';
  els.profile.value = '';
  els.level.value = '';
  render();
}

els.reset.addEventListener('click', resetFilters);
els.emptyReset.addEventListener('click', resetFilters);

els.cards.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (card) openModal(card.dataset.id, card);
});

els.modal.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.modal.hidden) closeModal();
});

/* ---------- Загрузка данных ---------- */

async function init() {
  try {
    const response = await fetch('data/olympiads.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    state.data = payload.olympiads;
    if (payload.updated) {
      const date = new Date(payload.updated);
      els.updated.textContent = `Обновлено ${date.toLocaleDateString('ru-RU')}`;
      els.updated.hidden = false;
    }
    fillProfileFilter();
    render();
  } catch (error) {
    els.count.textContent = 'Не удалось загрузить данные. Попробуйте обновить страницу.';
    console.error(error);
  }
}

init();
