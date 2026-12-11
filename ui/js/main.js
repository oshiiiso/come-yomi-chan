let savedSnapshot = '';
let savedConfig = null;
let lookPresets = {};
let overlayFonts = [];
let configEchoWait = 0;
let appMode = 'viewer';
let viewerCommentStick = true;
let viewerEventStick = true;
let previewPanePx = DEFAULT_SETTINGS_PREVIEW_PX;
let viewerEventPanePx = DEFAULT_VIEWER_EVENT_PANE_PX;
let viewerLayout = DEFAULT_VIEWER_LAYOUT;
let hotkeyCapture = '';
let viewerDock = structuredClone(DEFAULT_VIEWER_DOCK);
let fanLevelLook = structuredClone(DEFAULT_FAN_LEVEL_LOOK);
const viewerStickByLog = new Map();
let dockDrag = null;
let viewerFontSize = DEFAULT_VIEWER_FONT_SIZE;
let viewerFontSaveTimer = 0;
let viewerLayoutPersistChain = Promise.resolve();
let viewerSearchQuery = '';
let viewerFocusUser = null;
let lastStatus = { state: 'disconnected' };
let pendingConnectUser = null;
let lookupBusy = false;

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  const message = reason instanceof Error ? reason.message : String(reason || '');
  setToast(message || '操作に失敗しました', true);
});
window.addEventListener('error', (event) => {
  if (event.message) {
    setToast(event.message, true);
  }
});

async function init() {
  if (!window.liveTts || typeof window.liveTts.onStatusChanged !== 'function') {
    setToast('アプリの接続面が読み込めませんでした。再起動してください。', true);
    return;
  }
  $('btn-close')?.addEventListener('click', () => {
    void Promise.all([flushFormSave(), flushViewerLayoutPersist()]).finally(() =>
      window.liveTts.closeWindow(),
    );
  });
  $('btn-help')?.addEventListener('click', () => {
    closeTitlebarMenus();
    window.liveTts.openHelp();
  });
  bindTitlebarMenus();
  bindWindowChrome();
  bindListEditors();
  bindGiftNotifyAndProfiles();
  if (typeof window.liveTts.onPlaySound === 'function') {
    window.liveTts.onPlaySound((payload) => {
      if (typeof handleAppPlaySound === 'function') {
        handleAppPlaySound(payload);
      } else {
        playAppSound(payload);
      }
    });
  }
  if (typeof window.liveTts.onSpeechAudioControl === 'function') {
    window.liveTts.onSpeechAudioControl((payload) => {
      if (typeof handleAppSpeechAudioControl === 'function') {
        handleAppSpeechAudioControl(payload);
      }
    });
  }
  window.liveTts.onStatusChanged(applyStatus);
  window.liveTts.onConfigChanged((next) => {
    if (typeof mergeIncomingGiftCatalog === 'function') {
      mergeIncomingGiftCatalog(next);
    }
    if (configEchoWait > 0) {
      configEchoWait -= 1;
      savedConfig = next;
      // フォーム編集中でも配信ソースURLだけはポートに合わせて更新する
      if (typeof fillOverlayUrlUi === 'function') {
        fillOverlayUrlUi(next);
      }
      return;
    }
    if (isDirty()) {
      if (typeof fillOverlayUrlUi === 'function') {
        fillOverlayUrlUi(next);
      }
      return;
    }
    savedConfig = next;
    if (next?.viewerLogMaxRows) {
      VIEWER_MAX_ROWS = next.viewerLogMaxRows;
    }
    fillConfig(next);
    markClean();
  });
  window.liveTts.onNotice((payload) => {
    if (!payload || typeof payload !== 'object') {
      return;
    }
    const notice = payload;
    if (typeof notice.message === 'string' && notice.message) {
      setToast(notice.message, notice.ok === false);
    }
  });
  if (typeof window.liveTts.onViewerEvent === 'function') {
    window.liveTts.onViewerEvent(appendViewerEvent);
  }
  const [config, status] = await Promise.all([
    window.liveTts.getConfig(),
    window.liveTts.getStatus(),
  ]);
  savedConfig = config;
  fillConfig(config);
  // コメントログの復元
  if (typeof window.liveTts.getViewerLog === 'function') {
    try {
      const storedRows = await window.liveTts.getViewerLog();
      if (Array.isArray(storedRows) && storedRows.length > 0) {
        VIEWER_MAX_ROWS = config?.viewerLogMaxRows ?? 1000;
        for (const row of storedRows) {
          if (row && typeof row === 'object' && row.receivedAt && row.type) {
            appendViewerEvent({
              type: row.type,
              receivedAt: row.receivedAt,
              displayText: row.displayText || '',
              comment: row.comment || '',
              giftId: row.giftId || '',
              giftName: row.giftName || '',
              giftCount: row.giftCount || 0,
              diamondCount: row.diamondCount || 0,
              giftImageUrl: row.giftImageUrl || '',
              commentEmotes: Array.isArray(row.commentEmotes) ? row.commentEmotes : [],
              displayParts: Array.isArray(row.displayParts) ? row.displayParts : [],
              statusKind:
                row.statusKind === 'connected' || row.statusKind === 'disconnected'
                  ? row.statusKind
                  : undefined,
              user: {
                uniqueId: row.uniqueId || '',
                nickname: row.nickname || '',
                avatarUrl: row.avatarUrl || '',
                isFanClub: row.badges?.isFanClub === true,
                fanClubStatus: 0,
                isSuperFan: row.badges?.isSuperFan === true,
                fanClubLevel: row.badges?.fanClubLevel ?? 0,
                fanClubName: row.badges?.fanClubName ?? '',
                isModerator: row.badges?.isModerator === true,
                isAnchor: row.badges?.isAnchor === true,
              },
            });
          }
        }
      }
    } catch {
      // ログ復元エラーは無視
    }
  }
  applyStatus(status);
  await loadVoices();
  await loadTestGifts();
  markClean();
  activateAppMode('viewer');
  syncViewerEmpty();
  syncViewerLatestButton();

  $('mode-viewer').addEventListener('click', () => {
    void requestAppMode('viewer');
  });
  $('mode-settings').addEventListener('click', () => {
    void requestAppMode('settings');
  });
  $('viewer-workspace')?.addEventListener('scroll', (event) => {
    if (!event.target.classList?.contains('viewer')) {
      return;
    }
    if (typeof isViewerProgrammaticScroll === 'function' && isViewerProgrammaticScroll(event.target)) {
      setViewerStick(event.target, true);
    } else {
      setViewerStick(event.target, isViewerNearBottom(event.target));
    }
    syncViewerLatestButton();
    hideViewerUserMenu();
  }, true);
  $('btn-viewer-latest').addEventListener('click', () => {
    for (const log of allViewerLogs()) {
      scrollViewerLogToLatest(log);
    }
    syncViewerLatestButton();
  });
  $('btn-viewer-clear').addEventListener('click', async () => {
    const title = uiCopy.viewerLogClearTitle || 'コメントログを消しますか？';
    if (!window.confirm(title)) return;
    clearViewerLog();
    try {
      await window.liveTts.clearViewerLog();
    } catch { /* ignore */ }
    setToast(uiCopy.viewerLogClearOk || 'コメントログを消しました');
  });
  $('view-viewer')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-viewer-pane-clear]');
    if (!(button instanceof HTMLElement)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const title = uiCopy.viewerPaneClearTitle || 'この窓の行を消しますか？';
    if (!window.confirm(title)) {
      return;
    }
    const key = button.dataset.viewerPaneClear || '';
    const fromAttr = String(button.dataset.viewerPaneTypes || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    const types = clearViewerLogPane(key, fromAttr);
    try {
      if (types.length && typeof window.liveTts.clearViewerLogTypes === 'function') {
        await window.liveTts.clearViewerLogTypes(types);
      }
    } catch { /* ignore */ }
    setToast(uiCopy.viewerLogClearOk || 'コメントログを消しました');
  });
  const showViewerSamples = async () => {
    const result = await window.liveTts.previewOverlay('viewer');
    setToast(result?.message || uiCopy.viewerPreviewSamples, !result?.ok);
  };
  $('btn-viewer-preview-samples')?.addEventListener('click', () => {
    void showViewerSamples();
  });
  $('btn-guide-samples')?.addEventListener('click', () => {
    void showViewerSamples();
  });
  $('btn-guide-clear-samples')?.addEventListener('click', () => {
    clearViewerLog();
    setToast(uiCopy.viewerCleared);
  });
  const showOverlaySamples = async () => {
    const kinds = ['chat', 'ranking', 'alerts'];
    if (typeof previewSelectedOverlaySample === 'function') {
      let failed = null;
      for (const kind of kinds) {
        const result = await previewSelectedOverlaySample(kind);
        if (!result?.ok) {
          failed = result;
        }
      }
      setToast(
        failed?.message || uiCopy.overlayPreviewShown || '配信ソースにサンプルを表示しました',
        Boolean(failed),
      );
      return;
    }
    const streamSettings =
      typeof readOverlayStreamSettings === 'function' ? readOverlayStreamSettings() : undefined;
    let failed = null;
    for (const kind of kinds) {
      const result = await window.liveTts.previewOverlay('overlay', streamSettings, kind);
      if (!result?.ok) {
        failed = result;
      }
    }
    setToast(
      failed?.message || uiCopy.overlayPreviewShown || '配信ソースにサンプルを表示しました',
      Boolean(failed),
    );
  };
  const clearOverlaySamples = async () => {
    if (typeof clearSelectedOverlaySample === 'function') {
      const result = await clearSelectedOverlaySample('all');
      setToast(result.message, !result.ok);
      return;
    }
    const result = await window.liveTts.clearOverlay('all');
    setToast(result?.message || uiCopy.overlayClearChat, !result?.ok);
  };
  $('btn-overlay-samples-all')?.addEventListener('click', () => {
    void showOverlaySamples();
  });
  $('btn-overlay-samples-clear')?.addEventListener('click', () => {
    void clearOverlaySamples();
  });
  $('event-sections')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-event-section-btn]');
    if (!button) {
      return;
    }
    activateEventSection(button.dataset.eventSectionBtn);
  });
  $('look-sections')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-look-section-btn]');
    if (!button) {
      return;
    }
    activateLookSection(button.dataset.lookSectionBtn);
  });
  $('look-comment-sections')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-look-comment-btn]');
    if (!button) {
      return;
    }
    activateLookCommentSection(button.dataset.lookCommentBtn);
  });
  const bindSubtabKeys = (root, selector, activate) => {
    root?.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
        return;
      }
      const buttons = [...root.querySelectorAll(selector)];
      const index = buttons.indexOf(event.target);
      if (index < 0) {
        return;
      }
      event.preventDefault();
      const next =
        event.key === 'ArrowRight'
          ? (index + 1) % buttons.length
          : (index - 1 + buttons.length) % buttons.length;
      const button = buttons[next];
      activate(button);
      button.focus();
    });
  };
  bindSubtabKeys($('look-sections'), '[data-look-section-btn]', (button) => {
    activateLookSection(button.dataset.lookSectionBtn);
  });
  bindSubtabKeys($('look-comment-sections'), '[data-look-comment-btn]', (button) => {
    activateLookCommentSection(button.dataset.lookCommentBtn);
  });
  $('btn-viewer-save-log')?.addEventListener('click', async () => {
    if (typeof window.liveTts.saveSessionLog !== 'function') {
      setToast(uiCopy.viewerLogFailed, true);
      return;
    }
    const result = await window.liveTts.saveSessionLog();
    if (result?.cancelled) {
      return;
    }
    setToast(result?.message || uiCopy.viewerLogSaved, !result?.ok);
  });

  // --- 読み替え辞書 ---
  $('speech-replace-add')?.addEventListener('click', () => {
    const fromInput = $('speech-replace-from');
    const toInput = $('speech-replace-to');
    const from = fromInput?.value.trim() ?? '';
    const to = toInput?.value ?? '';
    if (!from) return;
    if (speechReplaceEntries.length >= SPEECH_REPLACE_MAX) {
      setToast(uiCopy.speechReplaceOverLimit || '上限に達しました', true);
      return;
    }
    const existing = speechReplaceEntries.findIndex((e) => e.from === from);
    if (existing >= 0) speechReplaceEntries.splice(existing, 1);
    speechReplaceEntries.push({ from, to });
    renderSpeechReplaceList();
    if (fromInput) fromInput.value = '';
    if (toInput) toInput.value = '';
    noteFormChanged();
  });
  $('speech-replace-clear-all')?.addEventListener('click', () => {
    if (speechReplaceEntries.length === 0) return;
    if (!window.confirm(uiCopy.speechReplaceClearAllTitle || '読み替え辞書を全部消しますか？')) return;
    speechReplaceEntries.length = 0;
    renderSpeechReplaceList();
    noteFormChanged();
  });
  $('speech-replace-export')?.addEventListener('click', async () => {
    const saved = await flushFormSave();
    if (!saved?.ok) return;
    const result = await window.liveTts.exportSpeechReplace();
    if (result?.canceled) return;
    setToast(result?.ok ? (uiCopy.speechReplaceExportOk || '書き出しました') : (uiCopy.speechReplaceExportFailed || '書き出しに失敗しました'), !result?.ok);
  });
  $('speech-replace-import')?.addEventListener('click', async () => {
    const result = await window.liveTts.importSpeechReplace();
    if (result?.canceled) return;
    if (result?.overLimit) {
      setToast(uiCopy.speechReplaceImportOverLimit || '上限を超えています', true);
      return;
    }
    if (!result?.ok) {
      setToast(uiCopy.speechReplaceImportFailed || '読み込みに失敗しました', true);
      return;
    }
    const lines = [];
    lines.push(uiCopy.speechReplaceImportConfirm || '今の辞書を上書きします。');
    if (result.skipped) {
      const skippedText =
        typeof uiCopy.speechReplaceImportSkipped === 'function'
          ? uiCopy.speechReplaceImportSkipped(result.skipped)
          : `不正な形式のため読み飛ばした行: ${result.skipped}`;
      lines.push(skippedText);
      lines.push(uiCopy.speechReplaceFormatExample || '例: w[タブ]わら または w,わら');
    }
    const confirmMsg = lines.join('\n');
    if (!window.confirm(`${uiCopy.speechReplaceImportConfirmTitle || '読み替え辞書を読み込みますか？'}\n\n${confirmMsg}`)) return;
    fillSpeechReplaceMap(result.entries ?? []);
    noteFormChanged();
    setToast(uiCopy.speechReplaceImportOk || '読み替え辞書を読み込みました');
  });
  $('viewer-search')?.addEventListener('input', () => {
    viewerSearchQuery = $('viewer-search').value || '';
    applyViewerSearch();
  });
  $('view-viewer')?.addEventListener('click', (event) => {
    if (event.detail > 1) {
      return;
    }
    if (event.target.closest('button, input, a, label, .viewer-toolbar')) {
      return;
    }
    const item = event.target.closest('.viewer__item');
    if (!item) {
      if (viewerFocusUser) {
        viewerFocusUser = null;
        applyViewerFocus();
      }
      return;
    }
    if (item.classList.contains('viewer__item--status')) {
      return;
    }
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && item.contains(selection.anchorNode)) {
      return;
    }
    toggleViewerFocus(item);
  });
  $('view-viewer')?.addEventListener('dblclick', (event) => {
    if (event.target.closest('button, input, a, label, .viewer-toolbar')) {
      return;
    }
    const item = event.target.closest('.viewer__item');
    if (!item || item.classList.contains('viewer__item--status')) {
      return;
    }
    const giftId = String(item.dataset.giftId || '').trim();
    if (!giftId || typeof applyGiftCatalogRenameForId !== 'function') {
      return;
    }
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    if (typeof hideViewerUserMenu === 'function') {
      hideViewerUserMenu();
    }
    const catalogName =
      typeof catalogGiftById === 'function' ? catalogGiftById(giftId)?.name : '';
    const giftName = String(catalogName || item.dataset.giftName || '').trim();
    void applyGiftCatalogRenameForId(giftId, giftName);
  });
  $('btn-viewer-layout-combined')?.addEventListener('click', () => {
    applyViewerLayout('combined', true);
  });
  $('btn-viewer-layout-split')?.addEventListener('click', () => {
    applyViewerLayout('split', true);
  });
  $('btn-viewer-layout-custom')?.addEventListener('click', () => {
    applyViewerLayout('custom', true);
  });
  $('speak-fan-sub-only')?.addEventListener('change', () => {
    syncSpeakFanOptions();
  });
  $('speak-fan-club-comments')?.addEventListener('change', () => {
    syncSpeakFanOptions();
  });
  $('skip-repeat-speech')?.addEventListener('change', () => {
    syncRepeatSpeechOptions();
  });
  $('fan-level-look')?.addEventListener('input', (event) => {
    if (!(event.target instanceof HTMLInputElement)) {
      return;
    }
    // 境目の入力途中は正規化しない（空や途中の数字で行が詰め替えられないようにする）
    if (event.target.matches('[data-fan-min]')) {
      for (const row of document.querySelectorAll('#fan-level-look-rows .fan-level-look__row')) {
        const min = Number(row.querySelector('[data-fan-min]')?.value);
        const preview = row.querySelector('.viewer__badge');
        if (preview) {
          preview.textContent = `${uiCopy.viewerBadgeFan}${clampFanLevel(min)}`;
          applyFanBadgeColor(preview, min);
        }
      }
      noteFormChanged();
      return;
    }
    if (!event.target.matches('[data-fan-color]')) {
      return;
    }
    // 色ダイアログ操作中も枠と × を追従（再描画するとピッカーが閉じるのでDOMはそのまま）
    const picker = event.target;
    const row = picker.closest('.fan-level-look__row');
    const color = String(picker.value || '').toLowerCase();
    const index = Number(picker.dataset.fanColor);
    if (Number.isFinite(index) && Array.isArray(fanLevelLook) && fanLevelLook[index]) {
      fanLevelLook[index] = { ...fanLevelLook[index], color };
    }
    for (const swatch of row?.querySelectorAll('.fan-level-swatch') || []) {
      swatch.classList.toggle(
        'is-active',
        String(swatch.dataset.color || '').toLowerCase() === color,
      );
    }
    const presetMatch = FAN_LEVEL_COLOR_PRESETS.some(
      (item) => String(item).toLowerCase() === color,
    );
    picker.classList.toggle('is-active', !presetMatch);
    const reset = row?.querySelector('[data-fan-color-reset]');
    if (typeof syncColorPickerResetButton === 'function') {
      syncColorPickerResetButton(reset, color, DEFAULT_FAN_LEVEL_COLORS[index]);
    } else if (reset instanceof HTMLButtonElement && Number.isFinite(index)) {
      reset.hidden = color === String(DEFAULT_FAN_LEVEL_COLORS[index] || '').toLowerCase();
    }
    refreshViewerFanBadges();
    noteFormChanged();
  });
  $('fan-level-look')?.addEventListener('change', () => {
    fanLevelLook = collectFanLevelLook();
    renderFanLevelLook();
    refreshViewerFanBadges();
    noteFormChanged();
  });
  $('fan-level-look')?.addEventListener('click', (event) => {
    const reset = event.target.closest('[data-fan-color-reset]');
    if (reset) {
      const index = Number(reset.dataset.fanColorReset);
      const picker = reset
        .closest('.fan-level-look__row')
        ?.querySelector(`[data-fan-color="${index}"]`);
      if (picker && DEFAULT_FAN_LEVEL_COLORS[index]) {
        picker.value = DEFAULT_FAN_LEVEL_COLORS[index];
      }
      fanLevelLook = collectFanLevelLook();
      renderFanLevelLook();
      refreshViewerFanBadges();
      noteFormChanged();
      return;
    }
    const swatch = event.target.closest('.fan-level-swatch');
    if (!swatch) {
      return;
    }
    const picker = swatch.closest('.fan-level-look__row')?.querySelector('[data-fan-color]');
    if (picker) {
      picker.value = swatch.dataset.color;
    }
    fanLevelLook = collectFanLevelLook();
    renderFanLevelLook();
    refreshViewerFanBadges();
    noteFormChanged();
  });
  $('viewer-display')?.addEventListener('change', () => {
    void persistViewerDisplay();
  });
  $('viewer-font-size')?.addEventListener('input', () => {
    applyViewerFontSize($('viewer-font-size').value);
    patchSnapshotViewerFontSize(viewerFontSize);
    schedulePersistViewerFontSize();
  });
  $('viewer-font-size')?.addEventListener('change', () => {
    window.clearTimeout(viewerFontSaveTimer);
    applyViewerFontSize($('viewer-font-size').value);
    patchSnapshotViewerFontSize(viewerFontSize);
    void persistViewerFontSize();
  });
  $('view-viewer')?.addEventListener('contextmenu', (event) => {
    const item = event.target.closest('.viewer__item');
    if (!item || item.classList.contains('viewer__item--status')) {
      return;
    }
    event.preventDefault();
    showViewerUserMenu(event, item);
  });
  $('viewer-user-menu-copy')?.addEventListener('click', () => {
    void copyViewerMenuField('comment');
  });
  $('viewer-user-menu-copy-id')?.addEventListener('click', () => {
    void copyViewerMenuField('id');
  });
  $('viewer-user-menu-copy-nickname')?.addEventListener('click', () => {
    void copyViewerMenuField('nickname');
  });
  $('viewer-user-menu-copy-gift')?.addEventListener('click', () => {
    void copyViewerMenuField('gift');
  });
  $('viewer-user-menu-mute')?.addEventListener('click', () => {
    void applyViewerUserAction('mute');
  });
  $('viewer-user-menu-block')?.addEventListener('click', () => {
    void applyViewerUserAction('block');
  });
  $('viewer-user-menu-nickname')?.addEventListener('click', () => {
    void applyViewerNicknameAction('set');
  });
  $('viewer-user-menu-nickname-clear')?.addEventListener('click', () => {
    void applyViewerNicknameAction('clear');
  });
  $('viewer-user-menu-gift-rename')?.addEventListener('click', () => {
    void applyViewerGiftCatalogAction('rename');
  });
  $('viewer-user-menu-gift-clear')?.addEventListener('click', () => {
    void applyViewerGiftCatalogAction('clear');
  });
  document.addEventListener('click', (event) => {
    const menu = $('viewer-user-menu');
    if (!menu || menu.hidden || menu.contains(event.target)) {
      return;
    }
    hideViewerUserMenu();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      hideViewerUserMenu();
    }
  });
  $('viewer-log-comments')?.addEventListener('scroll', hideViewerUserMenu);
  $('viewer-log-events')?.addEventListener('scroll', hideViewerUserMenu);
  bindPreviewPaneResize();
  const previewFrame = document.querySelector('.preview-frame');
  if (previewFrame instanceof HTMLElement && typeof ResizeObserver === 'function') {
    const previewZoomObserver = new ResizeObserver(() => {
      applyPreviewZoom();
    });
    previewZoomObserver.observe(previewFrame);
  }
  bindViewerPaneResize();

  for (const button of document.querySelectorAll('.tabs__btn')) {
    button.addEventListener('click', () => requestTab(button.dataset.tab));
  }
  document.querySelector('.tabs')?.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
      return;
    }
    const buttons = [...document.querySelectorAll('.tabs__btn')];
    const index = buttons.indexOf(event.target);
    if (index < 0) {
      return;
    }
    event.preventDefault();
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % buttons.length
        : (index - 1 + buttons.length) % buttons.length;
    const nextName = buttons[next].dataset.tab;
    void requestTab(nextName).then(() => {
      const current = document.querySelector('.tabs__btn.is-active');
      current?.focus();
    });
  });

  document.querySelector('.panel')?.addEventListener('input', (event) => {
    syncLookLabels();
    syncLookPresetButtons();
    if (typeof syncLikesLookLabels === 'function') {
      syncLikesLookLabels();
    }
    if (typeof syncLikesNeonHueField === 'function') {
      syncLikesNeonHueField();
    }
    if (typeof syncLikesLookPresetButtons === 'function') {
      syncLikesLookPresetButtons();
    }
    syncDisplayTimeUi();
    syncUiTheme();
    syncNeonHueField();
    syncRepeatSpeechOptions();
    syncPinOptions();
    noteFormChanged();
    pushLookPreview();
  });
  document.querySelector('.panel')?.addEventListener('change', (event) => {
    if (event.target?.id === 'test-gift') {
      return;
    }
    syncLookLabels();
    syncLookPresetButtons();
    if (typeof syncLikesLookLabels === 'function') {
      syncLikesLookLabels();
    }
    if (typeof syncLikesNeonHueField === 'function') {
      syncLikesNeonHueField();
    }
    if (typeof syncLikesLookPresetButtons === 'function') {
      syncLikesLookPresetButtons();
    }
    syncDisplayTimeUi();
    syncUiTheme();
    syncNeonHueField();
    syncRepeatSpeechOptions();
    syncPinOptions();
    noteFormChanged();
    pushLookPreview();
  });

  $('overlay-preview').addEventListener('load', () => {
    pushLookPreview();
    window.setTimeout(pushLookPreview, 200);
  });
  $('preview-font-size')?.addEventListener('input', () => {
    syncLookLabels();
    applyPreviewZoom();
  });

  for (const button of document.querySelectorAll('[data-look-preset]')) {
    button.addEventListener('click', () => applyLookPreset(button.dataset.lookPreset));
  }
  for (const button of document.querySelectorAll('[data-likes-look-preset]')) {
    button.addEventListener('click', () => {
      if (typeof applyLikesLookPreset === 'function') {
        applyLikesLookPreset(button.dataset.likesLookPreset);
      }
    });
  }
  $('look-motion-speed')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-motion-speed]');
    if (!button) {
      return;
    }
    syncMotionSpeedButtons(button.dataset.motionSpeed);
    noteFormChanged();
    pushLookPreview();
  });
  const pushRankingMotionPreview = () => {
    noteFormChanged();
    if (typeof window.liveTts?.pushOverlayRankingMotion !== 'function') {
      return;
    }
    const streamSettings =
      typeof readOverlayStreamSettings === 'function' ? readOverlayStreamSettings() : undefined;
    void window.liveTts.pushOverlayRankingMotion(streamSettings);
    if (typeof pushLookPreview === 'function') {
      pushLookPreview();
    }
  };
  $('overlay-ranking-motion')?.addEventListener('change', () => {
    pushRankingMotionPreview();
  });
  $('overlay-ranking-motion-speed')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-ranking-motion-speed]');
    if (!button) {
      return;
    }
    if (typeof syncRankingMotionSpeedButtons === 'function') {
      syncRankingMotionSpeedButtons(button.dataset.rankingMotionSpeed);
    }
    pushRankingMotionPreview();
  });
  $('btn-look-motion-replay')?.addEventListener('click', () => {
    pushLookPreview();
    replayLookMotion();
  });

  $('btn-connect').addEventListener('click', () => {
    void connectNow();
  });
  $('btn-connect-confirm').addEventListener('click', () => {
    if (pendingConnectUser) {
      void startConfirmedConnect(pendingConnectUser);
    }
  });
  $('btn-connect-cancel').addEventListener('click', () => {
    hideConnectConfirm();
  });
  $('connect-confirm').addEventListener('click', (event) => {
    if (event.target === $('connect-confirm')) {
      hideConnectConfirm();
    }
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('connect-confirm').hidden) {
      hideConnectConfirm();
    }
  });
  $('btn-guide-action').addEventListener('click', async () => {
    const action = $('btn-guide-action').dataset.action;
    if (action === 'setup') {
      await openConnectSetup();
      return;
    }
    if (action === 'connect') {
      await connectNow();
      return;
    }
    if (action === 'copy-url') {
      try {
        if (typeof copySelectedOverlayUrl === 'function') {
          const result = await copySelectedOverlayUrl('live', { kind: 'chat' });
          setToast(result.message, !result.ok);
          return;
        }
        const result = await window.liveTts.copyOverlayUrl();
        setToast(
          result && typeof result.message === 'string'
            ? result.message
            : uiCopy.copyFailed || 'コピーに失敗しました',
          !(result && result.ok),
        );
      } catch (_error) {
        setToast(uiCopy.copyFailed || 'コピーに失敗しました', true);
      }
    }
  });
  $('btn-disconnect').addEventListener('click', async () => {
    try {
      applyStatus(await window.liveTts.disconnect());
    } catch (error) {
      setToast(error instanceof Error ? error.message : '切断に失敗しました', true);
    }
  });
  const skipSpeechNow = async () => {
    const result = await window.liveTts.skipSpeech();
    setToast(result.message, !result.ok);
  };
  const clearSpeechNow = async () => {
    const result = await window.liveTts.clearSpeechQueue();
    setToast(result.message, !result.ok);
  };
  const clearPinNow = async () => {
    const result = await window.liveTts.clearOverlayPin();
    setToast(result.message, !result.ok);
  };
  const togglePauseNow = async () => {
    const result = await window.liveTts.toggleSpeechPause();
    if (result?.ok) {
      speechPausedUi = Boolean(result.paused);
      syncPauseMuteButtons();
    }
    setToast(result.message, !result.ok);
  };
  const toggleCommentMuteNow = async () => {
    const result = await window.liveTts.toggleCommentSoundMute();
    if (result?.ok) {
      commentSoundMutedUi = Boolean(result.muted);
      if (commentSoundMutedUi) {
        if (typeof clearLiveAppChimes === 'function') {
          clearLiveAppChimes();
        }
        if (typeof clearPendingAppTts === 'function') {
          clearPendingAppTts();
        }
        if (typeof skipAppTtsPlayback === 'function') {
          skipAppTtsPlayback();
        }
      }
      syncPauseMuteButtons();
    }
    setToast(result.message, !result.ok);
  };
  $('btn-skip-speech').addEventListener('click', () => {
    void skipSpeechNow();
  });
  $('btn-clear-speech').addEventListener('click', () => {
    void clearSpeechNow();
  });
  $('btn-clear-pin')?.addEventListener('click', () => {
    void clearPinNow();
  });
  $('btn-pause-speech')?.addEventListener('click', () => {
    void togglePauseNow();
  });
  $('btn-mute-comment-sound')?.addEventListener('click', () => {
    void toggleCommentMuteNow();
  });
  $('btn-always-on-top')?.addEventListener('click', () => {
    void persistWindowPrefs({
      alwaysOnTop: $('btn-always-on-top')?.getAttribute('aria-pressed') !== 'true',
    });
  });
  $('btn-compact-viewer')?.addEventListener('click', () => {
    void persistWindowPrefs({
      compactViewer: $('btn-compact-viewer')?.getAttribute('aria-pressed') !== 'true',
    });
  });
  $('hotkey-skip-speech')?.addEventListener('click', () => {
    startHotkeyCapture('hotkey-skip-speech');
  });
  $('hotkey-clear-speech')?.addEventListener('click', () => {
    startHotkeyCapture('hotkey-clear-speech');
  });
  $('hotkey-clear-pin')?.addEventListener('click', () => {
    startHotkeyCapture('hotkey-clear-pin');
  });
  $('hotkey-pause-speech')?.addEventListener('click', () => {
    startHotkeyCapture('hotkey-pause-speech');
  });
  $('hotkey-mute-comment-sound')?.addEventListener('click', () => {
    startHotkeyCapture('hotkey-mute-comment-sound');
  });
  $('hotkey-skip-unset')?.addEventListener('click', () => {
    unsetSpeechHotkey('hotkey-skip-speech');
  });
  $('hotkey-clear-unset')?.addEventListener('click', () => {
    unsetSpeechHotkey('hotkey-clear-speech');
  });
  $('hotkey-clear-pin-unset')?.addEventListener('click', () => {
    unsetSpeechHotkey('hotkey-clear-pin');
  });
  $('hotkey-pause-unset')?.addEventListener('click', () => {
    unsetSpeechHotkey('hotkey-pause-speech');
  });
  $('hotkey-mute-comment-sound-unset')?.addEventListener('click', () => {
    unsetSpeechHotkey('hotkey-mute-comment-sound');
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !hotkeyCapture) {
      closeTitlebarMenus();
    }
    if (hotkeyCapture) {
      event.preventDefault();
      if (event.key === 'Escape') {
        hotkeyCapture = '';
        syncSpeechHotkeyUi();
        return;
      }
      if (event.repeat) {
        return;
      }
      const key = hotkeyFromEvent(event);
      if (!key) {
        return;
      }
      const others = [
        ['hotkey-skip-speech', DEFAULT_SKIP_SPEECH_HOTKEY],
        ['hotkey-clear-speech', DEFAULT_CLEAR_SPEECH_HOTKEY],
        ['hotkey-clear-pin', DEFAULT_CLEAR_PIN_HOTKEY],
        ['hotkey-pause-speech', DEFAULT_PAUSE_SPEECH_HOTKEY],
        ['hotkey-mute-comment-sound', DEFAULT_MUTE_COMMENT_SOUND_HOTKEY],
      ].filter(([id]) => id !== hotkeyCapture);
      if (others.some(([id, fallback]) => key === speechHotkeyValue(id, fallback))) {
        setToast(uiCopy.invalidHotkeySame, true);
        return;
      }
      paintHotkeyButton(hotkeyCapture, key, false);
      hotkeyCapture = '';
      syncSpeechHotkeyUi();
      noteFormChanged();
      return;
    }
    if (event.repeat) {
      return;
    }
    const typing = event.target?.closest?.('input, textarea, select, [contenteditable="true"]');
    if (typing) {
      return;
    }
    const skip = speechHotkeyValue('hotkey-skip-speech', DEFAULT_SKIP_SPEECH_HOTKEY);
    const clear = speechHotkeyValue('hotkey-clear-speech', DEFAULT_CLEAR_SPEECH_HOTKEY);
    const pin = speechHotkeyValue('hotkey-clear-pin', DEFAULT_CLEAR_PIN_HOTKEY);
    const pause = speechHotkeyValue('hotkey-pause-speech', DEFAULT_PAUSE_SPEECH_HOTKEY);
    const mute = speechHotkeyValue(
      'hotkey-mute-comment-sound',
      DEFAULT_MUTE_COMMENT_SOUND_HOTKEY,
    );
    if (isHotkeyEvent(event, skip)) {
      event.preventDefault();
      void skipSpeechNow();
      return;
    }
    if (isHotkeyEvent(event, clear)) {
      event.preventDefault();
      void clearSpeechNow();
      return;
    }
    if (isHotkeyEvent(event, pin)) {
      event.preventDefault();
      void clearPinNow();
      return;
    }
    if (isHotkeyEvent(event, pause)) {
      event.preventDefault();
      void togglePauseNow();
      return;
    }
    if (isHotkeyEvent(event, mute)) {
      event.preventDefault();
      void toggleCommentMuteNow();
    }
  });
  if (typeof bindOverlayUrlUi === 'function') {
    bindOverlayUrlUi();
  }
  if (typeof bindEventAlertUi === 'function') {
    bindEventAlertUi();
  }
  if (typeof bindTemplateEditors === 'function') {
    bindTemplateEditors();
    if (typeof fillTemplateAccentColors === 'function' && savedConfig) {
      fillTemplateAccentColors(savedConfig);
    }
  }
  if (typeof bindNameColorResets === 'function') {
    bindNameColorResets();
  }
  async function applyReturnedConfig(result) {
    if (result.cancelled) {
      configEchoWait = Math.max(0, configEchoWait - 1);
      return;
    }
    if (result.config) {
      savedConfig = result.config;
      applyCopy(result.config);
      fillConfig(result.config);
      await loadVoices();
      markClean();
    } else {
      configEchoWait = Math.max(0, configEchoWait - 1);
    }
    if (result.message) {
      const warn =
        !result.ok ||
        (Array.isArray(result.missingSoundFiles) && result.missingSoundFiles.length > 0);
      setToast(result.message, warn);
    }
  }

  let configResetBusy = false;
  async function runConfigReset(action) {
    if (configResetBusy) {
      return;
    }
    configResetBusy = true;
    let armed = false;
    try {
      await settleFormSave();
      configEchoWait += 1;
      armed = true;
      const result = await action();
      if (!result?.ok && !result?.cancelled) {
        configEchoWait = Math.max(0, configEchoWait - 1);
      }
      armed = false;
      await applyReturnedConfig(
        result ?? { ok: false, message: uiCopy.resetTabFailed || '初期化に失敗しました' },
      );
    } catch {
      if (armed) {
        configEchoWait = Math.max(0, configEchoWait - 1);
      }
      setToast(uiCopy.resetTabFailed || '初期化に失敗しました', true);
    } finally {
      configResetBusy = false;
    }
  }
  $('btn-reset-config')?.addEventListener('click', () => {
    void runConfigReset(() => window.liveTts.resetConfig());
  });
  for (const button of document.querySelectorAll('[data-reset-tab]')) {
    button.addEventListener('click', () => {
      const tab = button.dataset.resetTab;
      void runConfigReset(() => window.liveTts.resetConfigTab(tab));
    });
  }
  $('btn-export-config')?.addEventListener('click', async () => {
    const saved = await flushFormSave();
    if (!saved?.ok) {
      return;
    }
    const result = await window.liveTts.exportConfig();
    if (result.cancelled || !result.message) {
      return;
    }
    setToast(result.message, !result.ok);
  });
  $('btn-import-config')?.addEventListener('click', async () => {
    await settleFormSave();
    configEchoWait += 1;
    const result = await window.liveTts.importConfig();
    await applyReturnedConfig(result);
  });
  $('btn-preview-tts').addEventListener('click', async () => {
    const saved = await flushFormSave();
      if (!saved.ok) {
        return;
    }
    const result = await window.liveTts.previewTts();
    setToast(result.message, !result.ok);
  });
  $('tts-engine').addEventListener('change', () => {
    $('tts-voice').dataset.selected = '';
    $('tts-voice').value = '';
    $('tts-credit-text').value = '';
    updateTtsEngineUi();
  });
  $('btn-reload-voices').addEventListener('click', async () => {
    const saved = await flushFormSave();
    if (!saved.ok) {
      return;
    }
    const ping = await window.liveTts.checkTtsEngine();
    setToast(ping.message, !ping.ok);
    await loadVoices();
    markClean();
  });
  $('btn-pick-voicevox').addEventListener('click', async () => {
    const result = await window.liveTts.pickVoicevoxExe();
    if (result.cancelled) {
      return;
    }
    if (!result.ok) {
      setToast(result.message, true);
      return;
    }
    $('voicevox-exe').value = result.path ?? '';
    noteFormChanged();
  });
  $('btn-launch-voicevox').addEventListener('click', async () => {
    const saved = await flushFormSave();
    if (!saved.ok) {
      return;
    }
    setToast(uiCopy.voicevoxLaunching);
    const result = await window.liveTts.launchVoicevox();
    setToast(result.message, !result.ok);
    if (result.ok) {
      await loadVoices();
      markClean();
    }
  });

  if (typeof bindCompanionAppsUi === 'function') {
    bindCompanionAppsUi();
  }
  $('btn-copy-credit').addEventListener('click', async () => {
    const saved = await flushFormSave();
    if (!saved.ok) {
      return;
    }
    const result = await window.liveTts.copyVoicevoxCredit();
    setToast(result.message, !result.ok);
  });
  $('btn-reload-gifts').addEventListener('click', async () => {
    await refreshTestGifts(true);
  });

  for (const button of document.querySelectorAll('[data-test-event]')) {
    button.addEventListener('click', async () => {
      const saved = await flushFormSave();
      if (!saved.ok) {
        return;
      }
      const type = button.dataset.testEvent;
      const count =
        button.dataset.testCount === 'milestone'
          ? Number($('like-milestone').value)
          : Number(button.dataset.testCount || '1');
      const result = await window.liveTts.sendTestEvent(
        type,
        count,
        type === 'gift' ? selectedTestGiftId() : '',
        {
          isFanClub: button.dataset.testFan === '1',
          fanClubStatus: Number(button.dataset.testFanStatus || '0'),
          isSuperFan: button.dataset.testSuper === '1',
          fanClubLevel: Number(button.dataset.testFanLevel || '0'),
          isModerator: button.dataset.testMod === '1',
          isAnchor: button.dataset.testAnchor === '1',
          diamondCount: button.dataset.testDiamonds
            ? Number(button.dataset.testDiamonds)
            : undefined,
          superFanBox: button.dataset.testBox === '1',
          portalJoin: button.dataset.testPortalJoin === '1',
        },
      );
      setToast(result.message, !result.ok);
    });
  }
}

init().catch((error) => {
  setToast(error instanceof Error ? error.message : '初期化に失敗しました', true);
});
