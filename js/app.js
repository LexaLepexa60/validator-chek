import * as api from './api.js';
import { esc, fmtDate, todayIso, emptyToNull, naturalCompare, copyText, icons } from './utils.js';

// ---------------------------------------------------------------------
//  Описание полей валидатора
// ---------------------------------------------------------------------
const FIELDS = [
  { key: 'serial_number',    label: 'Серийный номер',   required: true, mono: true },
  { key: 'sam_number',       label: 'Номер SAM (САМ)',  mono: true },
  { key: 'pin_code',         label: 'Пин-код',          secret: true },
  { key: 'ip_address',       label: 'IP-адрес',         mono: true },
  { key: 'phone_number',     label: 'Номер телефона' },
  { key: 'sim_number',       label: 'Номер SIM-карты',  mono: true },
  { key: 'department',       label: 'Подразделение',    list: 'dept-list' },
  { key: 'firmware_version', label: 'Версия прошивки' },
];
const FIELD_MAP = Object.fromEntries(FIELDS.map((f) => [f.key, f]));
const GROUPS = [
  { title: 'Идентификация',   keys: ['serial_number', 'sam_number', 'pin_code'] },
  { title: 'Сеть и связь',    keys: ['ip_address', 'phone_number', 'sim_number'] },
  { title: 'Размещение и ПО', keys: ['department', 'firmware_version'] },
];
const SEARCHABLE = FIELDS.filter((f) => !f.secret); // пин-код в поиске не участвует
const TABLE_COLS = 6;

// ---------------------------------------------------------------------
//  Состояние
// ---------------------------------------------------------------------
const state = {
  user: null,
  validators: [],
  logs: new Map(),      // validator_id -> [repair_log]
  types: [],            // справочник repair_types
  expanded: new Set(),
  query: '',
  field: 'all',
  sortKey: 'serial_number',
  sortDir: 1,
  logDesc: true,
  loading: false,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const tbody = $('#tbody');
const modalRoot = $('#modal-root');

// ---------------------------------------------------------------------
//  Уведомления
// ---------------------------------------------------------------------
function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 2800);
}
const errMsg = (e) => (e && e.message) || 'Неизвестная ошибка';

// ---------------------------------------------------------------------
//  Экраны / авторизация
// ---------------------------------------------------------------------
function showScreen(name) {
  $('#splash').classList.toggle('hidden', name !== 'splash');
  $('#login-screen').classList.toggle('hidden', name !== 'login');
  $('#app').classList.toggle('hidden', name !== 'app');
}

function showLoginError(text) {
  const box = $('#login-error');
  box.textContent = text || '';
  box.classList.toggle('hidden', !text);
}

async function enterApp(session) {
  $('#user-name').textContent = api.emailToLogin(session.user.email);
  showScreen('app');
  await loadAll();
}

function leaveApp() {
  // Убираем данные из памяти и из DOM
  state.validators = [];
  state.logs.clear();
  state.types = [];
  state.expanded.clear();
  state.query = '';
  state.field = 'all';
  tbody.innerHTML = '';
  closeAllModals();
  $('#login-form').reset();
  showScreen('login');
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const login = form.login.value.trim();
  const password = form.password.value;
  showLoginError('');
  if (!/^[A-Za-z0-9._-]+$/.test(login)) {
    showLoginError('Имя пользователя: латинские буквы, цифры и символы . _ -');
    return;
  }
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    await api.signIn(login, password);   // дальше сработает onAuthChange
  } catch (err) {
    showLoginError(errMsg(err));
  } finally {
    btn.disabled = false;
  }
});

$('#logout-btn').addEventListener('click', async () => {
  try { await api.signOut(); } catch (err) { toast(errMsg(err), 'error'); }
});

// ---------------------------------------------------------------------
//  Загрузка данных
// ---------------------------------------------------------------------
async function loadAll() {
  state.loading = true;
  renderTable();
  try {
    const [validators, types, logs] = await Promise.all([
      api.listValidators(), api.listRepairTypes(), api.listRepairLogs(),
    ]);
    state.validators = validators;
    state.types = types;
    state.logs = new Map();
    for (const l of logs) {
      if (!state.logs.has(l.validator_id)) state.logs.set(l.validator_id, []);
      state.logs.get(l.validator_id).push(l);
    }
  } catch (err) {
    toast(errMsg(err), 'error');
  } finally {
    state.loading = false;
    renderTable();
  }
}

// ---------------------------------------------------------------------
//  Рендер таблицы
// ---------------------------------------------------------------------
function visibleValidators() {
  const q = state.query.trim().toLowerCase();
  let list = state.validators;
  if (q) {
    const keys = state.field === 'all' ? SEARCHABLE.map((f) => f.key) : [state.field];
    list = list.filter((v) => keys.some((k) => String(v[k] ?? '').toLowerCase().includes(q)));
  }
  const { sortKey, sortDir } = state;
  return [...list].sort((a, b) => sortDir * naturalCompare(a[sortKey], b[sortKey]));
}

function summaryHtml(id) {
  const logs = state.logs.get(id) || [];
  if (!logs.length) return '<span class="badge">Без ремонтов</span>';
  const last = logs.reduce((m, l) => (l.repair_date > m ? l.repair_date : m), logs[0].repair_date);
  return `<span class="badge info">Ремонтов: ${logs.length}</span> <span class="muted">последний: ${fmtDate(last)}</span>`;
}

function rowHtml(v) {
  const open = state.expanded.has(v.id);
  return `
  <tr class="row${open ? ' expanded' : ''}" data-id="${v.id}">
    <td class="c-toggle"><button type="button" class="chev" data-act="toggle" aria-expanded="${open}" aria-label="Показать подробности">${icons.chevron}</button></td>
    <td class="mono" data-cell="serial_number"><b>${esc(v.serial_number)}</b></td>
    <td data-cell="department">${esc(v.department)}</td>
    <td class="mono" data-cell="ip_address">${esc(v.ip_address)}</td>
    <td data-cell="firmware_version">${esc(v.firmware_version)}</td>
    <td data-summary>${summaryHtml(v.id)}</td>
  </tr>
  <tr class="detail${open ? ' open' : ''}" data-detail-for="${v.id}">
    <td colspan="${TABLE_COLS}"><div class="collapse"><div class="collapse-inner">${open ? detailHtml(v) : ''}</div></div></td>
  </tr>`;
}

function renderTable() {
  const list = visibleValidators();
  tbody.innerHTML = list.map(rowHtml).join('');

  $('#count').textContent = state.loading ? 'Загрузка…' : `Показано: ${list.length} из ${state.validators.length}`;

  const empty = $('#empty');
  if (state.loading) {
    empty.textContent = 'Загрузка данных…';
  } else if (!state.validators.length) {
    empty.textContent = 'Пока нет ни одного валидатора. Нажмите «+ Добавить валидатор».';
  } else {
    empty.textContent = 'По вашему запросу ничего не найдено.';
  }
  empty.classList.toggle('hidden', list.length > 0 && !state.loading);

  $$('.grid thead th[data-sort]').forEach((th) => {
    th.classList.toggle('asc', th.dataset.sort === state.sortKey && state.sortDir === 1);
    th.classList.toggle('desc', th.dataset.sort === state.sortKey && state.sortDir === -1);
  });
  refreshDeptList();
}

function refreshDeptList() {
  const depts = [...new Set(state.validators.map((v) => v.department).filter(Boolean))].sort(naturalCompare);
  $('#dept-list').innerHTML = depts.map((d) => `<option value="${esc(d)}"></option>`).join('');
}

// ---------------------------------------------------------------------
//  Поля формы
// ---------------------------------------------------------------------
function fieldHtml(f, value) {
  const val = esc(value ?? '');
  const input = f.secret
    ? `<div class="pin-wrap">
         <input type="password" name="${f.key}" value="${val}" autocomplete="new-password" placeholder="••••" spellcheck="false">
         <button type="button" class="btn icon" data-act="toggle-pin" title="Показать / скрыть" aria-label="Показать или скрыть пин-код">${icons.eye}</button>
         <button type="button" class="btn icon" data-act="copy-pin" title="Копировать пин-код" aria-label="Копировать пин-код">${icons.copy}</button>
       </div>`
    : `<input type="text" name="${f.key}" value="${val}" autocomplete="off" spellcheck="false"
         ${f.required ? 'required' : ''} ${f.list ? `list="${f.list}"` : ''} ${f.mono ? 'class="mono"' : ''}>`;
  return `<label class="field"><span class="lbl">${f.label}${f.required ? ' *' : ''}</span>${input}</label>`;
}

function groupsHtml(v = {}) {
  return GROUPS.map((g) => `
    <fieldset class="group"><legend>${g.title}</legend>
      <div class="fields">${g.keys.map((k) => fieldHtml(FIELD_MAP[k], v[k])).join('')}</div>
    </fieldset>`).join('');
}

function readForm(form) {
  const out = {};
  for (const f of FIELDS) out[f.key] = emptyToNull(form.elements[f.key].value);
  if (!out.serial_number) throw new Error('Укажите серийный номер');
  return out;
}

// ---------------------------------------------------------------------
//  Раскрывающаяся карточка
// ---------------------------------------------------------------------
function detailHtml(v) {
  return `
  <div class="panel">
    <form class="card edit-form" data-id="${v.id}" autocomplete="off">
      <div class="card-head"><span>Данные валидатора</span></div>
      <div class="card-body">${groupsHtml(v)}</div>
      <div class="card-foot">
        <button type="submit" class="btn primary">Сохранить</button>
        <button type="reset" class="btn">Сбросить</button>
        <span class="spacer"></span>
        <button type="button" class="btn danger" data-act="delete">${icons.trash} Удалить запись</button>
      </div>
    </form>
    <div class="card log-card">
      <div class="card-head">
        <span>Лог ремонтов</span>
        <button type="button" class="btn primary small" data-act="add-repair">+ Добавить ремонт</button>
      </div>
      <div class="card-body" data-log-for="${v.id}">${logHtml(v.id)}</div>
    </div>
  </div>`;
}

function sortedLogs(id) {
  const arr = [...(state.logs.get(id) || [])];
  const dir = state.logDesc ? -1 : 1;
  arr.sort((a, b) =>
    dir * (a.repair_date.localeCompare(b.repair_date) || String(a.created_at).localeCompare(String(b.created_at))));
  return arr;
}

function logHtml(id) {
  const logs = sortedLogs(id);
  if (!logs.length) return '<div class="muted pad">Записей о ремонтах пока нет.</div>';
  const typeName = (tid) => state.types.find((t) => t.id === tid)?.name ?? '—';
  return `
  <table class="log-table">
    <thead><tr>
      <th class="w-date"><button type="button" class="th-btn" data-act="sort-log" title="Изменить порядок">Дата ${state.logDesc ? '▼' : '▲'}</button></th>
      <th>Вид ремонта</th><th>Комментарий</th><th class="w-act"></th>
    </tr></thead>
    <tbody>
      ${logs.map((l) => `
        <tr>
          <td>${fmtDate(l.repair_date)}</td>
          <td><span class="tag">${esc(typeName(l.repair_type_id))}</span></td>
          <td class="wrap">${esc(l.comment)}</td>
          <td class="w-act"><button type="button" class="btn icon small" data-act="del-repair" data-log="${l.id}" title="Удалить запись" aria-label="Удалить запись о ремонте">${icons.trash}</button></td>
        </tr>`).join('')}
    </tbody>
  </table>`;
}

function refreshLog(id) {
  const box = $(`[data-log-for="${id}"]`);
  if (box) box.innerHTML = logHtml(id);
  const cell = $(`tr.row[data-id="${id}"] [data-summary]`);
  if (cell) cell.innerHTML = summaryHtml(id);
}

function toggleRow(id) {
  const row = $(`tr.row[data-id="${id}"]`);
  const det = $(`tr.detail[data-detail-for="${id}"]`);
  if (!row || !det) return;
  const open = !state.expanded.has(id);
  const inner = $('.collapse-inner', det);
  if (open) {
    state.expanded.add(id);
    if (!inner.firstElementChild) inner.innerHTML = detailHtml(state.validators.find((v) => v.id === id));
    void det.offsetHeight; // reflow, чтобы анимация запустилась
  } else {
    state.expanded.delete(id);
  }
  row.classList.toggle('expanded', open);
  det.classList.toggle('open', open);
  $('.chev', row).setAttribute('aria-expanded', String(open));
}

// ---------------------------------------------------------------------
//  События таблицы (делегирование)
// ---------------------------------------------------------------------
tbody.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  const act = btn?.dataset.act;
  const rowEl = e.target.closest('tr.row');

  // Клик по строке (или стрелке) — раскрыть/свернуть
  if (rowEl && (!act || act === 'toggle')) {
    toggleRow(rowEl.dataset.id);
    return;
  }
  if (!btn) return;
  const detail = btn.closest('tr.detail');
  const id = detail?.dataset.detailFor;

  switch (act) {
    case 'toggle-pin': {
      const input = btn.closest('.pin-wrap').querySelector('input');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = show ? icons.eyeOff : icons.eye;
      break;
    }
    case 'copy-pin': {
      const val = btn.closest('.pin-wrap').querySelector('input').value;
      if (!val) { toast('Пин-код не задан'); break; }
      toast((await copyText(val)) ? 'Пин-код скопирован' : 'Не удалось скопировать', 'ok');
      break;
    }
    case 'add-repair':
      openRepairModal(id);
      break;
    case 'sort-log':
      state.logDesc = !state.logDesc;
      $$('[data-log-for]').forEach((el) => refreshLog(el.dataset.logFor));
      break;
    case 'del-repair': {
      if (!confirm('Удалить эту запись о ремонте?')) break;
      try {
        await api.deleteRepairLog(btn.dataset.log);
        state.logs.set(id, (state.logs.get(id) || []).filter((l) => l.id !== btn.dataset.log));
        refreshLog(id);
        toast('Запись о ремонте удалена');
      } catch (err) { toast(errMsg(err), 'error'); }
      break;
    }
    case 'delete': {
      const v = state.validators.find((x) => x.id === id);
      if (!confirm(`Удалить валидатор «${v.serial_number}» вместе со всем логом ремонтов? Действие необратимо.`)) break;
      try {
        await api.deleteValidator(id);
        state.validators = state.validators.filter((x) => x.id !== id);
        state.logs.delete(id);
        state.expanded.delete(id);
        renderTable();
        toast('Валидатор удалён');
      } catch (err) { toast(errMsg(err), 'error'); }
      break;
    }
  }
});

// Сохранение изменений валидатора
tbody.addEventListener('submit', async (e) => {
  const form = e.target.closest('form.edit-form');
  if (!form) return;
  e.preventDefault();
  const id = form.dataset.id;
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    const updated = await api.updateValidator(id, readForm(form));
    const i = state.validators.findIndex((v) => v.id === id);
    state.validators[i] = updated;
    const row = $(`tr.row[data-id="${id}"]`);
    row.querySelector('[data-cell=serial_number]').innerHTML = `<b>${esc(updated.serial_number)}</b>`;
    for (const k of ['department', 'ip_address', 'firmware_version']) {
      row.querySelector(`[data-cell=${k}]`).textContent = updated[k] ?? '';
    }
    refreshDeptList();
    toast('Изменения сохранены', 'ok');
  } catch (err) {
    toast(errMsg(err), 'error');
  } finally {
    btn.disabled = false;
  }
});

// Сортировка по заголовкам
$('.grid thead').addEventListener('click', (e) => {
  const th = e.target.closest('th[data-sort]');
  if (!th) return;
  if (state.sortKey === th.dataset.sort) state.sortDir *= -1;
  else { state.sortKey = th.dataset.sort; state.sortDir = 1; }
  renderTable();
});

// ---------------------------------------------------------------------
//  Поиск
// ---------------------------------------------------------------------
$('#search-field').innerHTML =
  '<option value="all">Все поля</option>' + SEARCHABLE.map((f) => `<option value="${f.key}">${f.label}</option>`).join('');

$('#search').addEventListener('input', (e) => { state.query = e.target.value; renderTable(); });
$('#search-field').addEventListener('change', (e) => { state.field = e.target.value; renderTable(); });
$('#search-clear').addEventListener('click', () => {
  state.query = ''; state.field = 'all';
  $('#search').value = ''; $('#search-field').value = 'all';
  renderTable();
});
$('#refresh-btn').innerHTML = icons.refresh;
$('#refresh-btn').addEventListener('click', loadAll);

// ---------------------------------------------------------------------
//  Модальные окна
// ---------------------------------------------------------------------
function closeAllModals() { modalRoot.innerHTML = ''; }

function showModal({ title, bodyHtml, confirmText, cancelText = 'Отменить', wide = false, onSubmit, onMount }) {
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `
    <form class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}" autocomplete="off">
      <div class="modal-head"><span>${esc(title)}</span><button type="button" class="x" data-close aria-label="Закрыть">×</button></div>
      <div class="modal-body">${bodyHtml}</div>
      <div class="alert modal-error hidden" role="alert"></div>
      <div class="modal-foot">
        <button type="submit" class="btn primary">${esc(confirmText)}</button>
        <button type="button" class="btn" data-close>${esc(cancelText)}</button>
      </div>
    </form>`;

  const form = $('form', overlay);
  const errBox = $('.modal-error', overlay);
  const submitBtn = $('button[type=submit]', overlay);

  const onKey = (e) => {
    if (e.key === 'Escape' && modalRoot.lastElementChild === overlay) close();
  };
  function close() {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  }
  document.addEventListener('keydown', onKey);

  overlay.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    submitBtn.disabled = true;
    try {
      await onSubmit(form);
      close();
    } catch (err) {
      errBox.textContent = errMsg(err);
      errBox.classList.remove('hidden');
      submitBtn.disabled = false;
    }
  });

  modalRoot.appendChild(overlay);
  onMount?.(form);
  const first = $('input:not([type=hidden]), select, textarea', form);
  first?.focus();
  return { close };
}

// ----- Добавление валидатора -----
function openAddValidator() {
  showModal({
    title: 'Новый валидатор',
    bodyHtml: groupsHtml(),
    confirmText: 'Создать',
    wide: true,
    onSubmit: async (form) => {
      const created = await api.createValidator(readForm(form));
      state.validators.push(created);
      renderTable();
      toast('Валидатор добавлен', 'ok');
    },
    onMount: (form) => {
      // «глаз» и копирование в окне создания
      form.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        const input = btn.closest('.pin-wrap')?.querySelector('input');
        if (!input) return;
        if (btn.dataset.act === 'toggle-pin') {
          const show = input.type === 'password';
          input.type = show ? 'text' : 'password';
          btn.innerHTML = show ? icons.eyeOff : icons.eye;
        } else if (btn.dataset.act === 'copy-pin') {
          if (!input.value) return toast('Пин-код не задан');
          toast((await copyText(input.value)) ? 'Пин-код скопирован' : 'Не удалось скопировать', 'ok');
        }
      });
    },
  });
}
$('#add-btn').addEventListener('click', openAddValidator);

// ----- Добавление ремонта -----
const NEW_TYPE = '__new__';

function typeOptionsHtml(selectedId = '') {
  return (
    `<option value="" ${selectedId ? '' : 'selected'}>— выберите вид ремонта —</option>` +
    state.types.map((t) => `<option value="${t.id}" ${t.id === selectedId ? 'selected' : ''}>${esc(t.name)}</option>`).join('') +
    `<option value="${NEW_TYPE}">＋ Создать новый вид ремонта…</option>`
  );
}

async function openRepairModal(validatorId) {
  // Подтягиваем свежий справочник (мог измениться у других пользователей)
  try { state.types = await api.listRepairTypes(); } catch { /* используем кэш */ }
  const v = state.validators.find((x) => x.id === validatorId);

  showModal({
    title: `Новый ремонт — ${v.serial_number}`,
    confirmText: 'Добавить',
    bodyHtml: `
      <label class="field"><span class="lbl">Дата ремонта *</span>
        <input type="date" name="date" value="${todayIso()}" required></label>

      <div class="field"><span class="lbl">Вид ремонта *</span>
        <div class="type-row">
          <select name="type" required>${typeOptionsHtml()}</select>
          <button type="button" class="btn icon" data-act="new-type" title="Создать новый вид ремонта" aria-label="Создать новый вид ремонта">${icons.plus}</button>
        </div>
        <div class="new-type hidden">
          <input type="text" name="newtype" placeholder="Название нового вида ремонта" maxlength="120">
          <button type="button" class="btn primary" data-act="type-ok">Ок</button>
          <button type="button" class="btn" data-act="type-cancel">Отмена</button>
        </div>
      </div>

      <label class="field"><span class="lbl">Описание *</span>
        <textarea name="comment" rows="4" placeholder="Что именно было отремонтировано" required></textarea></label>`,
    onSubmit: async (form) => {
      const typeId = form.elements.type.value;
      if (!typeId || typeId === NEW_TYPE) throw new Error('Выберите вид ремонта');
      const comment = form.elements.comment.value.trim();
      if (!comment) throw new Error('Заполните описание');
      const log = await api.createRepairLog({
        validator_id: validatorId,
        repair_type_id: typeId,
        repair_date: form.elements.date.value,
        comment,
      });
      if (!state.logs.has(validatorId)) state.logs.set(validatorId, []);
      state.logs.get(validatorId).push(log);
      refreshLog(validatorId);
      toast('Ремонт добавлен в лог', 'ok');
    },
    onMount: (form) => {
      const sel = form.elements.type;
      const box = $('.new-type', form);
      const input = form.elements.newtype;
      const okBtn = $('[data-act=type-ok]', form);
      let prev = '';

      const openNew = () => { box.classList.remove('hidden'); input.focus(); };
      const closeNew = () => { box.classList.add('hidden'); input.value = ''; };

      sel.addEventListener('change', () => {
        if (sel.value === NEW_TYPE) { sel.value = prev; openNew(); }
        else prev = sel.value;
      });

      async function confirmNew() {
        const name = input.value.trim().replace(/\s+/g, ' ');
        if (!name) { input.focus(); return; }
        okBtn.disabled = true;
        try {
          const t = await api.createRepairType(name);
          if (!state.types.some((x) => x.id === t.id)) state.types.push(t);
          state.types.sort((a, b) => naturalCompare(a.name, b.name));
          sel.innerHTML = typeOptionsHtml(t.id);
          prev = t.id;
          closeNew();
          toast(`Вид ремонта «${t.name}» сохранён`, 'ok');
        } catch (err) {
          toast(errMsg(err), 'error');
        } finally {
          okBtn.disabled = false;
        }
      }

      form.addEventListener('click', (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'new-type') openNew();
        else if (act === 'type-cancel') closeNew();
        else if (act === 'type-ok') confirmNew();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); confirmNew(); }
        else if (e.key === 'Escape') { e.stopPropagation(); closeNew(); }
      });
    },
  });
}

// ---------------------------------------------------------------------
//  Старт
// ---------------------------------------------------------------------
function boot() {
  if (!api.isConfigured) {
    showScreen('login');
    showLoginError('Приложение не настроено: укажите SUPABASE_URL и SUPABASE_ANON_KEY в файле js/config.js');
    $('#login-form').querySelectorAll('input, button').forEach((el) => (el.disabled = true));
    return;
  }
  api.onAuthChange((event, session) => {
    if (session) {
      if (state.user?.id === session.user.id) return;   // обновление токена и т.п.
      state.user = session.user;
      setTimeout(() => enterApp(session), 0);            // вне колбэка auth, во избежание блокировок
    } else {
      state.user = null;
      leaveApp();
    }
  });
}
boot();
