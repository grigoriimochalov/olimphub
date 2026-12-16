'use strict';

const state = {
  data: [],
  query: '',
  levels: new Set(),
  grades: new Set(),
  subject: '',
  registration: new Set(),
};

const els = {
  cards: document.getElementById('cards'),
  empty: document.getElementById('empty'),
  count: document.getElementById('results-count'),
  updated: document.getElementById('data-updated'),
  search: document.getElementById('search'),
  openFilters: document.getElementById('open-filters'),
  filtersBadge: document.getElementById('filters-badge'),
  filtersModal: document.getElementById('filters-modal'),
  filtersPanel: document.querySelector('#filters-modal .modal__panel'),
  filtersBackdrop: document.querySelector('#filters-modal .modal__backdrop'),
  filterLevels: document.getElementById('filter-levels'),
  filterGrades: document.getElementById('filter-grades'),
  filterRegistration: document.getElementById('filter-registration'),
  subject: document.getElementById('filter-subject'),
  filtersReset: document.getElementById('filters-reset'),
  filtersApply: document.getElementById('filters-apply'),
  emptyReset: document.getElementById('empty-reset'),
  modal: document.getElementById('modal'),
  modalPanel: document.querySelector('.modal__panel'),
  modalBackdrop: document.querySelector('.modal__backdrop'),
  modalContent: document.getElementById('modal-content'),
};

const ROMAN = { 1: 'I', 2: 'II', 3: 'III' };
const DAY = 86_400_000;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobileModal = matchMedia('(max-width: 640px)');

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

function plural(number, forms) {
  const n = Math.abs(number) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return forms[2];
  if (n1 > 1 && n1 < 5) return forms[1];
  if (n1 === 1) return forms[0];
  return forms[2];
}

function today() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function parseDay(value) {
  if (!value) return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function daysUntil(value) {
  return Math.round((parseDay(value) - today()) / DAY);
}

function formatDate(value) {
  return parseDay(value).toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
}

function formatDates(event) {
  if (!event.end || event.end === event.start) return formatDate(event.start);
  return `${formatDate(event.start)} — ${formatDate(event.end)}`;
}

function benefitLabel(item) {
  if (item.level === 'vsosh' || item.level === 0) return 'Особые льготы ВсОШ';
  const levels = [...new Set(item.profiles.map((p) => p.level).filter(Boolean))].sort();
  if (!levels.length && item.level) levels.push(item.level);
  if (!levels.length) return 'Уровень льготы уточняется';
  const first = levels[0];
  const last = levels.at(-1);
  return first === last
    ? `Льгота ${ROMAN[first]} уровня`
    : `Льготы ${ROMAN[first]}–${ROMAN[last]} уровней`;
}

function getStageStatus(item) {
  const stages = (item.schedules || []).flatMap((schedule) =>
    (schedule.stages || []).map((stage) => ({ ...stage, schedule }))
  );
  const active = stages.filter((stage) =>
    daysUntil(stage.start) <= 0 && (!stage.end || daysUntil(stage.end) >= 0)
  );
  const upcoming = stages.filter((stage) => daysUntil(stage.start) > 0)
    .sort((a, b) => daysUntil(a.start) - daysUntil(b.start));

  if (active.length) {
    active.sort((a, b) => (a.end ? daysUntil(a.end) : Infinity) - (b.end ? daysUntil(b.end) : Infinity));
    const stage = active[0];
    const remaining = stage.end ? daysUntil(stage.end) : null;
    const progress = stage.end
      ? Math.min(1, Math.max(.04, -daysUntil(stage.start) / Math.max(1, -daysUntil(stage.start) + remaining + 1)))
      : .5;
    return {
      kind: 'active',
      kicker: active.length > 1 ? `Идут этапы: ${active.length}` : 'Идёт этап',
      title: stage.name,
      count: remaining === 0 ? 'Сегодня' : remaining === null ? 'Идёт' : `${remaining} ${plural(remaining, ['день', 'дня', 'дней'])}`,
      caption: remaining === 0 ? 'завершается этап' : remaining === null ? 'дата завершения уточняется' : 'до завершения',
      progress,
      stage,
      schedule: stage.schedule,
    };
  }

  if (upcoming.length) {
    const stage = upcoming[0];
    const days = daysUntil(stage.start);
    return {
      kind: 'upcoming',
      kicker: 'Ближайший этап',
      title: stage.name,
      count: `${days} ${plural(days, ['день', 'дня', 'дней'])}`,
      caption: 'до начала',
      progress: 0,
      stage,
      schedule: stage.schedule,
    };
  }

  if (stages.length) {
    return {
      kind: 'finished',
      kicker: 'Сезон 2026/27',
      title: 'Все опубликованные этапы завершены',
      count: 'Завершено',
      caption: 'дождитесь нового расписания',
      progress: 1,
      stage: null,
      schedule: null,
    };
  }

  return {
    kind: 'unknown',
    kicker: 'Календарь 2026/27',
    title: item.scheduleNote || 'Расписание пока не добавлено',
    count: 'Сроки',
    caption: 'уточняются',
    progress: 0,
    stage: null,
    schedule: null,
  };
}

function getRegistrationStatus(item) {
  const registrations = (item.schedules || []).flatMap((schedule) =>
    (schedule.registration || []).map((period) => ({ ...period, schedule }))
  );
  const open = registrations.filter((period) =>
    daysUntil(period.start) <= 0 && (!period.end || daysUntil(period.end) >= 0)
  );
  const upcoming = registrations.filter((period) => daysUntil(period.start) > 0)
    .sort((a, b) => daysUntil(a.start) - daysUntil(b.start));

  if (open.length) {
    const period = open[0];
    return {
      kind: 'open',
      label: 'Регистрация открыта',
      detail: period.end ? `До ${formatDate(period.end)}` : 'Дата окончания уточняется',
      period,
    };
  }
  if (upcoming.length) {
    return {
      kind: 'soon',
      label: 'Регистрация пока закрыта',
      detail: `Откроется ${formatDate(upcoming[0].start)}`,
      period: upcoming[0],
    };
  }
  if (registrations.length) {
    return { kind: 'closed', label: 'Регистрация закрыта', detail: 'Опубликованные сроки прошли', period: null };
  }

  const manual = {
    open: { kind: 'open', label: 'Регистрация открыта' },
    closed: { kind: 'closed', label: 'Регистрация закрыта' },
    pending: { kind: 'soon', label: 'Регистрация пока закрыта' },
    varies: { kind: 'varies', label: 'Регистрация по профилям' },
    school: { kind: 'varies', label: 'Регистрация через школу' },
  }[item.registrationStatus];
  if (manual) {
    return { ...manual, detail: item.registrationNote || '', period: null };
  }
  return { kind: 'unknown', label: 'Регистрация уточняется', detail: 'Проверьте сайт организатора', period: null };
}

function matchesFilters(item) {
  if (state.levels.size) {
    const matchesLevel = item.profiles.some((p) => state.levels.has(p.level))
      || (typeof item.level === 'number' && state.levels.has(item.level));
    if (!matchesLevel) return false;
  }
  if (state.grades.size && !(item.grades || []).some((grade) => state.grades.has(grade))) return false;
  if (state.subject && !item.profiles.some((p) => p.profile.trim().toLowerCase() === state.subject)) return false;
  if (state.registration.size) {
    const kind = getRegistrationStatus(item).kind;
    const isOpen = kind === 'open';
    const isClosed = kind === 'soon' || kind === 'closed';
    if (!((isOpen && state.registration.has('open')) || (isClosed && state.registration.has('closed')))) return false;
  }
  if (state.query) {
    const haystack = [item.name, item.organizer || '', ...item.profiles.map((p) => p.profile)]
      .join(' ').toLowerCase();
    if (!haystack.includes(state.query)) return false;
  }
  return true;
}

function levelLabel(item) {
  if (item.level === 'vsosh' || item.level === 0) return 'ВсОШ';
  const levels = [...new Set(item.profiles.map((p) => p.level).filter(Boolean))].sort();
  if (!levels.length && item.level) levels.push(item.level);
  if (!levels.length) return 'Перечневая';
  const first = levels[0];
  const last = levels.at(-1);
  return first === last
    ? `${ROMAN[first]} уровень`
    : `${ROMAN[first]}–${ROMAN[last]} уровня`;
}

function registrationText(registration) {
  if (registration.kind === 'open' && registration.period?.end) {
    return `Регистрация до ${formatDate(registration.period.end)}`;
  }
  if (registration.kind === 'soon' && registration.period) {
    return `Регистрация откроется ${formatDate(registration.period.start)}`;
  }
  return registration.label;
}

function renderCard(item) {
  const registration = getRegistrationStatus(item);
  const level = levelLabel(item);
  const subjects = [...new Set(item.profiles
    .flatMap((p) => (p.subjects || p.profile).split(','))
    .map((subject) => capitalize(subject.trim()))
    .filter(Boolean))];
  const shownSubjects = subjects.slice(0, 5);
  const rest = subjects.length - shownSubjects.length;
  const grades = item.gradesLabel || 'Уточняется';

  return `
    <button type="button" class="card" data-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)}. ${escapeHtml(level)}. ${escapeHtml(registration.label)}">
      <span class="card__level">${escapeHtml(level)}</span>
      <h2 class="card__name">${escapeHtml(item.name)}</h2>
      ${shownSubjects.length ? `
        <div class="card__subjects">
          ${shownSubjects.map((subject) => `<span class="card__subject">${escapeHtml(subject)}</span>`).join('')}
          ${rest > 0 ? `<span class="card__subject card__subject--more">ещё ${rest}</span>` : ''}
        </div>` : ''}
      <div class="card__meta">
        <div class="card__meta-item">
          <span class="card__meta-label">Класс</span>
          <span class="card__meta-value">${escapeHtml(grades)}</span>
        </div>
        <div class="card__meta-item">
          <span class="card__meta-label">Льгота</span>
          <span class="card__meta-value">${escapeHtml(benefitLabel(item))}</span>
        </div>
      </div>
      <p class="card__registration card__registration--${registration.kind}">${escapeHtml(registrationText(registration))}</p>
    </button>`;
}

function activeFilterCount() {
  return state.levels.size + state.grades.size + state.registration.size + (state.subject ? 1 : 0);
}

function render() {
  const filtered = state.data.filter(matchesFilters);
  els.cards.innerHTML = filtered.map(renderCard).join('');
  els.empty.hidden = filtered.length > 0;
  els.count.textContent = `${filtered.length} ${plural(filtered.length, ['олимпиада', 'олимпиады', 'олимпиад'])} из ${state.data.length}`;
  const active = activeFilterCount();
  els.filtersBadge.hidden = active === 0;
  els.filtersBadge.textContent = active;
  els.filtersApply.textContent = `Показать ${filtered.length} ${plural(filtered.length, ['олимпиаду', 'олимпиады', 'олимпиад'])}`;
}

function fillSubjectFilter() {
  const subjects = [...new Set(state.data.flatMap((o) => o.profiles.map((p) => p.profile.trim().toLowerCase())))]
    .sort((a, b) => a.localeCompare(b, 'ru'));
  for (const subject of subjects) {
    const option = document.createElement('option');
    option.value = subject;
    option.textContent = capitalize(subject);
    els.subject.append(option);
  }
}

function springTo({ from, to, dampingRatio = 1, response = .32, velocity = 0, onUpdate, onRest }) {
  const omega = (2 * Math.PI) / response;
  let x = from;
  let v = velocity;
  let last = null;
  let raf;

  const step = (time) => {
    if (last === null) last = time;
    const dt = Math.min((time - last) / 1000, 1 / 30);
    last = time;
    const acceleration = -omega * omega * (x - to) - 2 * dampingRatio * omega * v;
    v += acceleration * dt;
    x += v * dt;
    onUpdate(x);
    if (Math.abs(x - to) < .0005 && Math.abs(v) < .001) {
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

let modalSpring = null;
let modalOrigin = null;
let lastFocused = null;

function applyModalProgress(progress) {
  const p = Math.max(0, Math.min(1, progress));
  els.modalBackdrop.style.opacity = p;
  if (mobileModal.matches) {
    els.modalPanel.style.opacity = reducedMotion ? p : 1;
    els.modalPanel.style.transform = reducedMotion ? 'none' : `translate3d(0, ${(1 - p) * 100}%, 0)`;
    els.modalPanel.style.transformOrigin = '';
  } else {
    els.modalPanel.style.opacity = Math.min(1, Math.max(0, (p - .2) / .8));
    els.modalPanel.style.transform = `scale(${.94 + .06 * p})`;
    if (modalOrigin) els.modalPanel.style.transformOrigin = `${modalOrigin.x}px ${modalOrigin.y}px`;
  }
}

function eventState(event) {
  if (daysUntil(event.start) > 0) {
    const days = daysUntil(event.start);
    return { className: 'future', text: `через ${days} ${plural(days, ['день', 'дня', 'дней'])}` };
  }
  if (!event.end || daysUntil(event.end) >= 0) {
    if (!event.end) return { className: 'active', text: 'идёт сейчас' };
    const days = daysUntil(event.end);
    return { className: 'active', text: days === 0 ? 'завершается сегодня' : `осталось ${days} ${plural(days, ['день', 'дня', 'дней'])}` };
  }
  return { className: 'past', text: 'завершён' };
}

function renderEvents(events, title) {
  if (!events?.length) return '';
  return `
    <div class="schedule__group">
      <h4>${escapeHtml(title)}</h4>
      <ul>
        ${events.map((event) => {
          const status = eventState(event);
          return `
            <li class="event-list event-list--${status.className}">
              <span class="event-list__name">${escapeHtml(event.name)}</span>
              <span class="event-list__dates">${escapeHtml(formatDates(event))}</span>
              <span class="event-list__state">${escapeHtml(status.text)}</span>
            </li>`;
        }).join('')}
      </ul>
    </div>`;
}

function renderSchedule(schedule, currentSchedule, onlyOne) {
  const status = getStageStatus({ schedules: [schedule] });
  const isOpen = onlyOne || currentSchedule === schedule || status.kind === 'active';
  return `
    <details class="schedule" ${isOpen ? 'open' : ''}>
      <summary>
        <span>${escapeHtml(schedule.name)}</span>
        <a class="summary-link" href="${escapeHtml(schedule.url)}" target="_blank" rel="noopener">Источник</a>
      </summary>
      <div class="schedule__events">
        ${renderEvents(schedule.registration, 'Регистрация')}
        ${renderEvents(schedule.stages, 'Этапы')}
        <p class="modal__note">${escapeHtml(schedule.source)}</p>
      </div>
    </details>`;
}

function renderModal(item) {
  const status = getStageStatus(item);
  const registration = getRegistrationStatus(item);
  const rows = item.profiles.map((profile) => `
    <tr>
      <td>${escapeHtml(capitalize(profile.profile))}</td>
      <td>${profile.subjects ? escapeHtml(profile.subjects) : '—'}</td>
      <td>${profile.level ? `${ROMAN[profile.level]} уровень` : '—'}</td>
    </tr>`).join('');

  els.modalContent.innerHTML = `
    <div class="modal__header">
      <p class="modal__benefit">${escapeHtml(benefitLabel(item))}</p>
      <h2 id="modal-title">${escapeHtml(item.name)}</h2>
      ${item.organizer ? `<p class="modal__organizer">${escapeHtml(item.organizer)}</p>` : ''}
    </div>

    <div class="modal__dashboard">
      <div class="modal__now">
        <span class="modal__now-label">${escapeHtml(status.kicker)}</span>
        <strong>${escapeHtml(status.title)}</strong>
        <p>${escapeHtml(status.count)} · ${escapeHtml(status.caption)}</p>
      </div>
      <div class="modal__now">
        <span class="modal__now-label">Регистрация</span>
        <strong>${escapeHtml(registration.label)}</strong>
        <p>${escapeHtml(registration.detail)}</p>
      </div>
    </div>

    <section class="modal__section">
      <h3>Профили и уровни льгот</h3>
      ${item.profiles.length ? `
        <table class="profiles">
          <thead><tr><th>Профиль</th><th>Предметы перечня</th><th>Льгота</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>` : '<p>Профили уточняются на официальном сайте</p>'}
    </section>

    <section class="modal__section">
      <h3>Льготы при поступлении</h3>
      <p>${escapeHtml(benefitLabel(item))} — значение из перечня РСОШ. Конкретную льготу, подтверждающий балл ЕГЭ и список направлений устанавливает вуз в своих правилах приёма.</p>
    </section>

    <section class="modal__section">
      <h3>Этапы и регистрация</h3>
      ${item.schedules?.length
        ? item.schedules.map((schedule) => renderSchedule(schedule, status.schedule, item.schedules.length === 1)).join('')
        : item.stages?.length
          ? `<ul class="stages">${item.stages.map((stage) => `<li><span>${escapeHtml(stage.name)}</span><span class="stage__dates">${escapeHtml(stage.dates)}</span></li>`).join('')}</ul><p class="modal__note">Точные даты зависят от региона и предмета</p>`
          : `<p>${escapeHtml(item.scheduleNote || 'Даты 2026/27 пока не опубликованы в подключённых источниках')}</p>`}
    </section>

    ${item.registration ? `
      <section class="modal__section">
        <h3>Как зарегистрироваться</h3>
        <p>${escapeHtml(item.registration)}</p>
      </section>` : ''}

    ${item.description ? `
      <section class="modal__section">
        <h3>Об олимпиаде</h3>
        <p>${escapeHtml(item.description)}</p>
      </section>` : ''}

    ${item.website ? `
      <a class="modal__link" href="${escapeHtml(item.website)}" target="_blank" rel="noopener">
        Официальный сайт
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"></path></svg>
      </a>` : ''}`;
}

function animateModal(from, to, done) {
  modalSpring?.cancel();
  if (reducedMotion) {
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

function openModal(id, card) {
  const item = state.data.find((o) => o.id === id);
  if (!item) return;
  lastFocused = card;
  renderModal(item);
  els.modal.hidden = false;
  els.modalContent.scrollTop = 0;
  document.body.classList.add('modal-open');

  const cardRect = card.getBoundingClientRect();
  const panelRect = els.modalPanel.getBoundingClientRect();
  modalOrigin = {
    x: cardRect.left + cardRect.width / 2 - panelRect.left,
    y: cardRect.top + cardRect.height / 2 - panelRect.top,
  };
  applyModalProgress(0);

  animateModal(modalSpring ? modalSpring.value : 0, 1, () => {
    els.modal.querySelector('.modal__close').focus();
  });
}

function closeModal() {
  if (els.modal.hidden) return;
  animateModal(modalSpring ? modalSpring.value : 1, 0, () => {
    els.modal.hidden = true;
    document.body.classList.remove('modal-open');
    lastFocused?.focus();
  });
}

function trapFocus(event) {
  if (event.key !== 'Tab') return;
  const panel = !els.modal.hidden ? els.modalPanel
    : !els.filtersModal.hidden ? els.filtersPanel
      : null;
  if (!panel) return;
  const focusable = [...panel.querySelectorAll('button, a[href], summary, input, select, [tabindex]:not([tabindex="-1"])')]
    .filter((element) => element.getClientRects().length > 0);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

els.search.addEventListener('input', (event) => {
  state.query = event.target.value.trim().toLowerCase();
  render();
});

function toggleChip(chip, set) {
  const value = chip.dataset.numeric !== undefined ? Number(chip.dataset.value) : chip.dataset.value;
  const active = !set.has(value);
  if (active) set.add(value);
  else set.delete(value);
  chip.classList.toggle('chip--active', active);
  chip.setAttribute('aria-pressed', String(active));
  render();
}

els.filterLevels.addEventListener('click', (event) => {
  const chip = event.target.closest('.chip');
  if (chip) toggleChip(chip, state.levels);
});
els.filterGrades.addEventListener('click', (event) => {
  const chip = event.target.closest('.chip');
  if (chip) toggleChip(chip, state.grades);
});
els.filterRegistration.addEventListener('click', (event) => {
  const chip = event.target.closest('.chip');
  if (chip) toggleChip(chip, state.registration);
});
els.subject.addEventListener('change', (event) => {
  state.subject = event.target.value;
  render();
});

function resetFilters() {
  state.query = '';
  state.subject = '';
  state.levels.clear();
  state.grades.clear();
  state.registration.clear();
  els.search.value = '';
  els.subject.value = '';
  for (const chip of document.querySelectorAll('.chip--active')) {
    chip.classList.remove('chip--active');
    chip.setAttribute('aria-pressed', 'false');
  }
  render();
}

let filtersSpring = null;
let filtersOrigin = null;
let filtersLastFocused = null;

function applyFiltersProgress(progress) {
  const p = Math.max(0, Math.min(1, progress));
  els.filtersBackdrop.style.opacity = p;
  if (mobileModal.matches) {
    els.filtersPanel.style.opacity = reducedMotion ? p : 1;
    els.filtersPanel.style.transform = reducedMotion ? 'none' : `translate3d(0, ${(1 - p) * 100}%, 0)`;
    els.filtersPanel.style.transformOrigin = '';
  } else {
    els.filtersPanel.style.opacity = Math.min(1, Math.max(0, (p - .2) / .8));
    els.filtersPanel.style.transform = `scale(${.94 + .06 * p})`;
    if (filtersOrigin) els.filtersPanel.style.transformOrigin = `${filtersOrigin.x}px ${filtersOrigin.y}px`;
  }
}

function animateFilters(from, to, done) {
  filtersSpring?.cancel();
  if (reducedMotion) {
    applyFiltersProgress(to);
    done?.();
    return;
  }
  filtersSpring = springTo({
    from,
    to,
    velocity: filtersSpring?.velocity ?? 0,
    onUpdate: applyFiltersProgress,
    onRest: done,
  });
}

function openFilters() {
  if (!els.modal.hidden) return;
  filtersLastFocused = document.activeElement;
  els.filtersModal.hidden = false;
  document.body.classList.add('modal-open');

  const buttonRect = els.openFilters.getBoundingClientRect();
  const panelRect = els.filtersPanel.getBoundingClientRect();
  filtersOrigin = {
    x: buttonRect.left + buttonRect.width / 2 - panelRect.left,
    y: buttonRect.top + buttonRect.height / 2 - panelRect.top,
  };
  applyFiltersProgress(0);

  animateFilters(filtersSpring ? filtersSpring.value : 0, 1, () => {
    els.filtersModal.querySelector('.modal__close').focus();
  });
}

function closeFilters() {
  if (els.filtersModal.hidden) return;
  animateFilters(filtersSpring ? filtersSpring.value : 1, 0, () => {
    els.filtersModal.hidden = true;
    document.body.classList.remove('modal-open');
    filtersLastFocused?.focus();
  });
}

els.openFilters.addEventListener('click', openFilters);
els.filtersApply.addEventListener('click', closeFilters);
els.filtersReset.addEventListener('click', resetFilters);
els.filtersModal.addEventListener('click', (event) => {
  if (event.target.closest('[data-close-filters]')) closeFilters();
});

els.emptyReset.addEventListener('click', resetFilters);
els.cards.addEventListener('click', (event) => {
  const card = event.target.closest('.card');
  if (card) openModal(card.dataset.id, card);
});
els.modal.addEventListener('click', (event) => {
  if (event.target.closest('[data-close]')) closeModal();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!els.filtersModal.hidden) closeFilters();
    else if (!els.modal.hidden) closeModal();
  }
  trapFocus(event);
});
mobileModal.addEventListener('change', () => {
  if (!els.modal.hidden) applyModalProgress(1);
  if (!els.filtersModal.hidden) applyFiltersProgress(1);
});

async function init() {
  try {
    const response = await fetch('data/olympiads.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    state.data = payload.olympiads;
    if (payload.updated) {
      els.updated.textContent = `· Обновлено ${new Date(payload.updated).toLocaleDateString('ru-RU')}`;
      els.updated.hidden = false;
    }
    fillSubjectFilter();
    render();
  } catch (error) {
    els.count.textContent = 'Не удалось загрузить данные. Попробуйте обновить страницу';
    console.error(error);
  }
}

init();
