/** 一緒に起動するアプリ一覧（設定フォーム用） */

const COMPANION_APPS_UI_MAX = 10;
const COMPANION_NAME_UI_MAX = 40;

/** @type {Array<{ id: string, name: string, exePath: string, launchOnStart: boolean, runAsAdmin: boolean }>} */
let companionAppEntries = [];

function companionAppsListEl() {
  return document.getElementById('companion-apps-list');
}

function companionAppsEmptyEl() {
  return document.getElementById('companion-apps-empty');
}

function companionAppsAddBtn() {
  return document.getElementById('btn-companion-add');
}

function createCompanionAppIdUi() {
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeCompanionAppEntriesUi(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const used = new Set();
  const out = [];
  for (const item of value) {
    if (out.length >= COMPANION_APPS_UI_MAX) {
      break;
    }
    if (!item || typeof item !== 'object') {
      continue;
    }
    let id = String(item.id ?? '').trim();
    if (!id || used.has(id)) {
      id = createCompanionAppIdUi();
    }
    used.add(id);
    const exePath = String(item.exePath ?? '').trim();
    const name = String(item.name ?? '').trim().slice(0, COMPANION_NAME_UI_MAX) || 'アプリ';
    out.push({
      id,
      name,
      exePath,
      launchOnStart: item.launchOnStart === true,
      runAsAdmin: item.runAsAdmin === true,
    });
  }
  return out;
}

function setCompanionAppEntries(entries) {
  companionAppEntries = normalizeCompanionAppEntriesUi(entries);
  renderCompanionAppsList();
}

function getCompanionAppEntries() {
  return companionAppEntries.map((entry) => ({ ...entry }));
}

function escapeCompanionHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function companionCopy(key, fallback) {
  if (typeof uiCopy === 'object' && uiCopy && typeof uiCopy[key] === 'string' && uiCopy[key]) {
    return uiCopy[key];
  }
  return fallback;
}

function renderCompanionAppsList() {
  const list = companionAppsListEl();
  const empty = companionAppsEmptyEl();
  const addBtn = companionAppsAddBtn();
  if (!(list instanceof HTMLElement)) {
    return;
  }

  const nameLabel = companionCopy('companionNameLabel', '表示名');
  const pathLabel = companionCopy('companionPathLabel', '場所');
  const launchLabel = companionCopy('companionLaunchLabel', '起動');
  const removeLabel = companionCopy('companionRemoveLabel', '削除');
  const launchOnStartLabel = companionCopy(
    'companionLaunchOnStartLabel',
    'コメ読みちゃん起動時に一緒に起動する',
  );
  const runAsAdminLabel = companionCopy('companionRunAsAdminLabel', '管理者として起動する');

  list.replaceChildren();
  for (const entry of companionAppEntries) {
    const item = document.createElement('li');
    item.className = 'companion-apps__item setting-block';
    item.dataset.companionId = entry.id;
    item.innerHTML = `
      <label class="field">
        <span>${escapeCompanionHtml(nameLabel)}</span>
        <input class="companion-apps__name" type="text" maxlength="${COMPANION_NAME_UI_MAX}" autocomplete="off" spellcheck="false" value="${escapeCompanionHtml(entry.name)}" />
      </label>
      <label class="field">
        <span>${escapeCompanionHtml(pathLabel)}</span>
        <div class="control-row">
          <input class="path-input companion-apps__path" type="text" autocomplete="off" spellcheck="false" value="${escapeCompanionHtml(entry.exePath)}" />
          <button class="btn btn--ghost" type="button" data-companion-pick="${escapeCompanionHtml(entry.id)}">参照</button>
        </div>
      </label>
      <div class="row companion-apps__actions">
        <button class="btn" type="button" data-companion-launch="${escapeCompanionHtml(entry.id)}">${escapeCompanionHtml(launchLabel)}</button>
        <button
          class="btn btn--ghost companion-apps__remove"
          type="button"
          data-companion-remove="${escapeCompanionHtml(entry.id)}"
          aria-label="${escapeCompanionHtml(entry.name || 'アプリ')} を削除"
          title="${escapeCompanionHtml(removeLabel)}"
        >×</button>
      </div>
      <div class="option-stack">
        <label class="check check--wrap">
          <input class="companion-apps__launch-on-start" type="checkbox" ${entry.launchOnStart ? 'checked' : ''} />
          <span>${escapeCompanionHtml(launchOnStartLabel)}</span>
        </label>
        <label class="check check--wrap">
          <input class="companion-apps__run-as-admin" type="checkbox" ${entry.runAsAdmin ? 'checked' : ''} />
          <span>${escapeCompanionHtml(runAsAdminLabel)}</span>
        </label>
      </div>
    `;
    list.appendChild(item);
  }

  if (empty instanceof HTMLElement) {
    empty.classList.toggle('is-hidden', companionAppEntries.length > 0);
    empty.textContent = companionCopy(
      'companionEmpty',
      'まだありません。「アプリを追加」で .exe を選んでください',
    );
  }
  if (addBtn instanceof HTMLButtonElement) {
    addBtn.disabled = companionAppEntries.length >= COMPANION_APPS_UI_MAX;
    addBtn.textContent = companionCopy('companionAddLabel', 'アプリを追加');
  }
}

function readCompanionAppsFromDom() {
  const list = companionAppsListEl();
  if (!(list instanceof HTMLElement)) {
    return getCompanionAppEntries();
  }
  const next = [];
  for (const item of list.querySelectorAll('.companion-apps__item')) {
    if (!(item instanceof HTMLElement)) {
      continue;
    }
    const id = String(item.dataset.companionId ?? '').trim();
    if (!id) {
      continue;
    }
    const nameInput = item.querySelector('.companion-apps__name');
    const pathInput = item.querySelector('.companion-apps__path');
    const launchOnStart = item.querySelector('.companion-apps__launch-on-start');
    const runAsAdmin = item.querySelector('.companion-apps__run-as-admin');
    next.push({
      id,
      name:
        nameInput instanceof HTMLInputElement
          ? nameInput.value.trim().slice(0, COMPANION_NAME_UI_MAX)
          : 'アプリ',
      exePath: pathInput instanceof HTMLInputElement ? pathInput.value.trim() : '',
      launchOnStart: launchOnStart instanceof HTMLInputElement ? launchOnStart.checked : false,
      runAsAdmin: runAsAdmin instanceof HTMLInputElement ? runAsAdmin.checked : false,
    });
  }
  companionAppEntries = normalizeCompanionAppEntriesUi(next);
  return getCompanionAppEntries();
}

function syncCompanionAppsFromDom() {
  readCompanionAppsFromDom();
}

async function addCompanionAppFromPicker() {
  if (companionAppEntries.length >= COMPANION_APPS_UI_MAX) {
    if (typeof setToast === 'function') {
      setToast(companionCopy('companionAtLimit', '一緒に起動するアプリは10個までです'), true);
    }
    return;
  }
  if (!window.liveTts?.pickCompanionExe) {
    return;
  }
  const result = await window.liveTts.pickCompanionExe('');
  if (result?.cancelled) {
    return;
  }
  if (!result?.ok) {
    if (typeof setToast === 'function') {
      setToast(result?.message || '追加に失敗しました', true);
    }
    return;
  }
  syncCompanionAppsFromDom();
  companionAppEntries.push({
    id: createCompanionAppIdUi(),
    name: String(result.name ?? '').trim().slice(0, COMPANION_NAME_UI_MAX) || 'アプリ',
    exePath: String(result.path ?? '').trim(),
    launchOnStart: false,
    runAsAdmin: false,
  });
  companionAppEntries = normalizeCompanionAppEntriesUi(companionAppEntries);
  renderCompanionAppsList();
  if (typeof noteFormChanged === 'function') {
    noteFormChanged();
  }
}

async function pickCompanionAppPath(id) {
  const entry = companionAppEntries.find((item) => item.id === id);
  if (!entry || !window.liveTts?.pickCompanionExe) {
    return;
  }
  const result = await window.liveTts.pickCompanionExe(entry.exePath || '');
  if (result?.cancelled) {
    return;
  }
  if (!result?.ok) {
    if (typeof setToast === 'function') {
      setToast(result?.message || '参照に失敗しました', true);
    }
    return;
  }
  syncCompanionAppsFromDom();
  const target = companionAppEntries.find((item) => item.id === id);
  if (!target) {
    return;
  }
  target.exePath = String(result.path ?? '').trim();
  if (!target.name.trim() || target.name === 'アプリ') {
    target.name = String(result.name ?? '').trim().slice(0, COMPANION_NAME_UI_MAX) || target.name;
  }
  renderCompanionAppsList();
  if (typeof noteFormChanged === 'function') {
    noteFormChanged();
  }
}

function removeCompanionApp(id) {
  syncCompanionAppsFromDom();
  companionAppEntries = companionAppEntries.filter((entry) => entry.id !== id);
  renderCompanionAppsList();
  if (typeof noteFormChanged === 'function') {
    noteFormChanged();
  }
}

async function launchCompanionApp(id) {
  if (typeof flushFormSave !== 'function' || !window.liveTts?.launchCompanion) {
    return;
  }
  const saved = await flushFormSave();
  if (!saved?.ok) {
    return;
  }
  const entry = getCompanionAppEntries().find((item) => item.id === id);
  const launching = companionCopy('companionLaunching', 'アプリを起動しています…');
  if (typeof setToast === 'function') {
    setToast(entry?.name ? `${entry.name}を起動しています…` : launching);
  }
  const result = await window.liveTts.launchCompanion(id);
  if (typeof setToast === 'function') {
    setToast(result?.message || '起動に失敗しました', !result?.ok);
  }
}

function bindCompanionAppsUi() {
  const addBtn = companionAppsAddBtn();
  if (addBtn) {
    addBtn.addEventListener('click', () => {
      void addCompanionAppFromPicker();
    });
  }

  const list = companionAppsListEl();
  if (!(list instanceof HTMLElement)) {
    return;
  }

  list.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const pick = target.closest('[data-companion-pick]');
    if (pick instanceof HTMLElement) {
      void pickCompanionAppPath(String(pick.dataset.companionPick ?? ''));
      return;
    }
    const launch = target.closest('[data-companion-launch]');
    if (launch instanceof HTMLElement) {
      void launchCompanionApp(String(launch.dataset.companionLaunch ?? ''));
      return;
    }
    const remove = target.closest('[data-companion-remove]');
    if (remove instanceof HTMLElement) {
      removeCompanionApp(String(remove.dataset.companionRemove ?? ''));
    }
  });

  list.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    if (
      target.classList.contains('companion-apps__name') ||
      target.classList.contains('companion-apps__path') ||
      target.classList.contains('companion-apps__launch-on-start') ||
      target.classList.contains('companion-apps__run-as-admin')
    ) {
      syncCompanionAppsFromDom();
      if (typeof noteFormChanged === 'function') {
        noteFormChanged();
      }
    }
  });

  list.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    if (
      target.classList.contains('companion-apps__name') ||
      target.classList.contains('companion-apps__path')
    ) {
      if (typeof noteFormChanged === 'function') {
        noteFormChanged();
      }
    }
  });
}
