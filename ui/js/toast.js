function formatUserCopy(template, name) {
  return String(template || '').split('{user}').join(name);
}

function toastMessageText() {
  return $('toast-text')?.textContent || $('toast')?.textContent || '';
}

function helpTopicForToast(text) {
  const topics = uiCopy.helpTopics;
  if (!text || !topics || typeof topics !== 'object') {
    return '';
  }
  return typeof topics[text] === 'string' ? topics[text] : '';
}

let toastClearTimer = 0;
let toastEpoch = 0;
let toastDismissBound = false;

function clearToastTimer() {
  if (toastClearTimer) {
    window.clearTimeout(toastClearTimer);
    toastClearTimer = 0;
  }
}

function toastClearDelayMs(text, isError, hasHelp) {
  if (hasHelp) {
    return 10000;
  }
  const raw = String(text || '');
  const lines = raw.split('\n').length;
  const long = raw.length > 80 || lines > 1;
  if (isError && long) {
    return Math.min(30000, 8000 + lines * 2000);
  }
  if (isError) {
    return 6000;
  }
  if (long) {
    return Math.min(20000, 5000 + lines * 1500);
  }
  return 3500;
}

function scheduleToastClear(text, delayMs) {
  clearToastTimer();
  if (!text || delayMs <= 0) {
    return;
  }
  const epoch = toastEpoch;
  toastClearTimer = window.setTimeout(() => {
    toastClearTimer = 0;
    if (epoch === toastEpoch && toastMessageText() === text) {
      setToast('');
    }
  }, delayMs);
}

function bindToastDismiss() {
  if (toastDismissBound) {
    return;
  }
  const el = $('toast');
  if (!el) {
    return;
  }
  toastDismissBound = true;
  el.addEventListener('click', (event) => {
    if (event.target instanceof HTMLElement && event.target.closest('.toast__help')) {
      return;
    }
    if (!toastMessageText()) {
      return;
    }
    setToast('');
  });
}

/** 画面・タブ移動時。成功も失敗も残さない（フォーム検証の「出っぱなし」防止）。 */
function clearOkToast() {
  if (!toastMessageText()) {
    return;
  }
  setToast('');
}

function setToast(text, isError = false) {
  const el = $('toast');
  if (!el) {
    return;
  }
  bindToastDismiss();
  toastEpoch += 1;
  clearToastTimer();
  el.classList.toggle('is-error', Boolean(isError && text));
  el.classList.toggle('is-dismissible', Boolean(text));
  el.replaceChildren();
  if (!text) {
    el.removeAttribute('title');
    return;
  }
  const message = document.createElement('span');
  message.id = 'toast-text';
  message.className = 'toast__text';
  message.textContent = text;
  el.append(message);
  const topic = isError ? helpTopicForToast(text) : '';
  if (topic && typeof window.liveTts?.openHelp === 'function') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast__help';
    button.textContent = uiCopy.helpOpenLabel || 'ヘルプ';
    button.addEventListener('click', () => {
      void window.liveTts.openHelp(topic);
    });
    el.append(button);
  }
  el.title = uiCopy.toastDismissHint || 'クリックで閉じる';
  scheduleToastClear(text, toastClearDelayMs(text, isError, Boolean(topic)));
}
