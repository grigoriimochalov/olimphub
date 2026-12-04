'use strict';

const state = {
  data: [],
  query: '',
  subject: '',
  level: '',
  grade: '',
};

const els = {
  cards: document.getElementById('cards'),
  empty: document.getElementById('empty'),
  count: document.getElementById('results-count'),
  updated: document.getElementById('data-updated'),
  search: document.getElementById('search'),
  subject: document.getElementById('filter-subject'),
  level: document.getElementById('filter-level'),
  grade: document.getElementById('filter-grade'),
  reset: document.getElementById('reset'),
  emptyReset: document.getElementById('empty-reset'),
  modal: document.getElementById('modal'),
  modalContent: document.getElementById('modal-content'),
};

const ROMAN = { 1: 'I', 2: 'II', 3: 'III' };

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function levelBadge(level) {
  if (level === 'vsosh' || level === 0) {
    return '<span class="level level--vsosh">ВсОШ</span>';
  }
  const n = Number(level);
  return `<span class="level level--${n}">${ROMAN[n]} уровень</span>`;
}

function gradeMatches(item, grade) {
  if (!grade) return true;
  const g = Number(grade);
  return Array.isArray(item.grades) && item.grades.includes(g);
}

function matchesFilters(item) {
  if (state.level && String(item.level) !== state.level) return false;
  if (state.subject && !item.subjects.includes(state.subject)) return false;
  if (!gradeMatches(item, state.grade)) return false;
  if (state.query) {
    const haystack = `${item.name} ${item.organizer} ${item.subjects.join(' ')}`.toLowerCase();
    if (!haystack.includes(state.query)) return false;
  }
  return true;
}

function renderCard(item) {
  const subjects = item.subjects
    .map((s) => `<span class="tag tag--subject">${escapeHtml(s)}</span>`)
    .join('');
  return `
    <button type="button" class="card" data-id="${escapeHtml(item.id)}">
      <div class="card__top">
        <h2 class="card__name">${escapeHtml(item.name)}</h2>
        ${levelBadge(item.level)}
      </div>
      <p class="card__organizer">${escapeHtml(item.organizer)}</p>
      <div class="card__meta">
        ${subjects}
        <span class="tag">${escapeHtml(item.gradesLabel)}</span>
        ${item.format ? `<span class="tag">${escapeHtml(item.format)}</span>` : ''}
      </div>
    </button>`;
}

function render() {
  const filtered = state.data.filter(matchesFilters);
  els.cards.innerHTML = filtered.map(renderCard).join('');
  els.empty.hidden = filtered.length > 0;
  els.count.textContent = `Найдено олимпиад: ${filtered.length} из ${state.data.length}`;
  const hasFilters = state.query || state.subject || state.level || state.grade;
  els.reset.hidden = !hasFilters;
}

function fillSubjectFilter() {
  const subjects = [...new Set(state.data.flatMap((o) => o.subjects))].sort((a, b) =>
    a.localeCompare(b, 'ru')
  );
  for (const s of subjects) {
    const option = document.createElement('option');
    option.value = s;
    option.textContent = s;
    els.subject.append(option);
  }
}

/* ---------- Модальное окно ---------- */

function renderModal(item) {
  const stages = (item.stages || [])
    .map(
      (s) => `
      <li>
        <span>${escapeHtml(s.name)}</span>
        <span class="stage__dates">${escapeHtml(s.dates)}</span>
      </li>`
    )
    .join('');

  els.modalContent.innerHTML = `
    <div class="modal__header">
      ${levelBadge(item.level)}
      <h2 id="modal-title">${escapeHtml(item.name)}</h2>
      <p class="modal__organizer">Организатор: ${escapeHtml(item.organizer)}</p>
    </div>
    <div class="modal__tags">
      ${item.subjects.map((s) => `<span class="tag tag--subject">${escapeHtml(s)}</span>`).join('')}
      <span class="tag">${escapeHtml(item.gradesLabel)}</span>
      ${item.format ? `<span class="tag">${escapeHtml(item.format)}</span>` : ''}
    </div>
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
    ${stages ? `
    <section class="modal__section">
      <h3>Этапы</h3>
      <ul class="stages">${stages}</ul>
    </section>` : ''}
    ${item.benefits ? `
    <section class="modal__section">
      <h3>Льготы при поступлении</h3>
      <p>${escapeHtml(item.benefits)}</p>
    </section>` : ''}
    <a class="modal__link" href="${escapeHtml(item.website)}" target="_blank" rel="noopener">
      Официальный сайт ↗
    </a>`;
}

function openModal(id) {
  const item = state.data.find((o) => o.id === id);
  if (!item) return;
  renderModal(item);
  els.modal.hidden = false;
  document.body.style.overflow = 'hidden';
  els.modal.querySelector('.modal__close').focus();
}

function closeModal() {
  els.modal.hidden = true;
  document.body.style.overflow = '';
}

/* ---------- События ---------- */

els.search.addEventListener('input', (e) => {
  state.query = e.target.value.trim().toLowerCase();
  render();
});
els.subject.addEventListener('change', (e) => {
  state.subject = e.target.value;
  render();
});
els.level.addEventListener('change', (e) => {
  state.level = e.target.value;
  render();
});
els.grade.addEventListener('change', (e) => {
  state.grade = e.target.value;
  render();
});

function resetFilters() {
  state.query = state.subject = state.level = state.grade = '';
  els.search.value = '';
  els.subject.value = '';
  els.level.value = '';
  els.grade.value = '';
  render();
}

els.reset.addEventListener('click', resetFilters);
els.emptyReset.addEventListener('click', resetFilters);

els.cards.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (card) openModal(card.dataset.id);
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
      els.updated.textContent = `Данные обновлены ${date.toLocaleDateString('ru-RU')}`;
      els.updated.hidden = false;
    }
    fillSubjectFilter();
    render();
  } catch (error) {
    els.count.textContent = 'Не удалось загрузить данные. Попробуйте обновить страницу.';
    console.error(error);
  }
}

init();
