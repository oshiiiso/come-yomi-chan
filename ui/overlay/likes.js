(() => {
  const rootEl = document.getElementById('likes-root');
  const boardsEl = document.getElementById('likes-boards');
  const boardLikesEl = document.getElementById('likes-board-likes');
  const boardDiamondsEl = document.getElementById('likes-board-diamonds');
  const isPreview = new URLSearchParams(location.search).has('preview');
  const isEmbed = new URLSearchParams(location.search).get('embed') === '1';
  if (isEmbed) {
    document.documentElement.dataset.embed = '1';
  }
  let embedRankingMode = '';
  let embedRankingMax = 0;
  let embedRankingEnabled = true;
  let embedLikeSyncMode = 'live';
  let embedLikePollSec = 30;
  let streamLikeSyncMode = 'live';
  let streamLikePollSec = 30;
  let pollHoldPayload = null;
  let pollTimer = 0;
  let pollAppliedAt = 0;
  let lastRankingPayload = null;

  const likesBoardState = {
    listEl: document.getElementById('likes-list'),
    rowByKey: new Map(),
    countTweenByKey: new Map(),
    motionGen: 0,
    entries: [],
  };
  const diamondsBoardState = {
    listEl: document.getElementById('likes-list-diamonds'),
    rowByKey: new Map(),
    countTweenByKey: new Map(),
    motionGen: 0,
    entries: [],
  };
  let listEl = likesBoardState.listEl;
  let rowByKey = likesBoardState.rowByKey;
  let countTweenByKey = likesBoardState.countTweenByKey;
  let motionGen = likesBoardState.motionGen;
  let entries = likesBoardState.entries;
  const DEFAULT_NAME_COLORS = window.OverlayNameColors?.DEFAULT_NAME_COLORS || [
    '#5eead4',
    '#93c5fd',
    '#fcd34d',
    '#f9a8d4',
    '#86efac',
  ];
  const DEFAULT_LIKES_LOOK = {
    theme: 'standard',
    fontFamily: 'default',
    fontCss: '"Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif',
    fontSize: 22,
    bgOpacity: 48,
    showAvatar: true,
    avatarSize: 36,
    itemRadius: 14,
    rowGap: 6,
    panelWidth: 420,
    showUnit: true,
    neonHue: 280,
  };
  const DEFAULT_RANKING_MOTION = 'slide';
  const DEFAULT_RANKING_MOTION_MS = 480;

  let nameColorEnabled = true;
  let nameColors = [...DEFAULT_NAME_COLORS];
  let enabled = true;
  let rankingMode = 'likes';
  let likesLook = { ...DEFAULT_LIKES_LOOK };
  let rankingMotion = DEFAULT_RANKING_MOTION;
  let rankingMotionMs = DEFAULT_RANKING_MOTION_MS;
  let socket = null;
  let reconnectTimer = 0;

  function normalizeRankingMode(value) {
    if (
      value === 'diamonds' ||
      value === 'both-vertical' ||
      value === 'both-horizontal'
    ) {
      return value;
    }
    return 'likes';
  }

  function isBothMode(mode) {
    return mode === 'both-vertical' || mode === 'both-horizontal';
  }

  function syncBoardShell(mode, visible = true) {
    const both = isBothMode(mode);
    if (boardsEl instanceof HTMLElement) {
      boardsEl.dataset.layout =
        mode === 'both-horizontal' ? 'horizontal' : mode === 'both-vertical' ? 'vertical' : 'single';
    }
    if (boardLikesEl instanceof HTMLElement) {
      boardLikesEl.hidden = !visible || mode === 'diamonds';
      boardLikesEl.dataset.showTitle = both ? '1' : '0';
    }
    if (boardDiamondsEl instanceof HTMLElement) {
      boardDiamondsEl.hidden = !visible || mode === 'likes';
      boardDiamondsEl.dataset.showTitle = both ? '1' : '0';
    }
  }

  function currentBoard() {
    return listEl === diamondsBoardState.listEl ? diamondsBoardState : likesBoardState;
  }

  function saveActiveBoard(board) {
    board.motionGen = motionGen;
    board.entries = entries;
  }

  function loadBoard(board) {
    listEl = board.listEl;
    rowByKey = board.rowByKey;
    countTweenByKey = board.countTweenByKey;
    motionGen = board.motionGen;
    entries = board.entries;
  }

  function withBoard(board, unitMode, fn) {
    const previous = currentBoard();
    saveActiveBoard(previous);
    loadBoard(board);
    const previousMode = rankingMode;
    rankingMode = unitMode;
    try {
      fn();
    } finally {
      saveActiveBoard(board);
      loadBoard(previous);
      rankingMode = previousMode;
    }
  }

  function prefersReducedMotion() {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  }

  const RANKING_HEART_PATH =
    'M12 20.6s-6.8-4.3-9.2-8.2C1.1 9.6 2.2 6.2 5.5 5.5c2-.4 3.7.4 4.8 2L12 9.4l1.7-1.9c1.1-1.6 2.8-2.4 4.8-2 3.3.7 4.4 4.1 2.7 6.9-2.4 3.9-9.2 8.2-9.2 8.2z';
  const RANKING_DIAMOND_PATH = 'M12 2.2 21.2 12 12 21.8 2.8 12 12 2.2z';

  function rankingUnitSvg(mode) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', mode === 'diamonds' ? RANKING_DIAMOND_PATH : RANKING_HEART_PATH);
    svg.append(path);
    return svg;
  }

  function paintRankingUnit(unit, mode) {
    const next = mode === 'diamonds' ? 'diamonds' : 'likes';
    unit.className = 'likes-unit';
    unit.setAttribute('role', 'img');
    unit.setAttribute('aria-label', next === 'diamonds' ? 'ダイヤ' : 'いいね');
    if (unit.dataset.mode === next && unit.querySelector('svg')) {
      return;
    }
    unit.dataset.mode = next;
    unit.replaceChildren(rankingUnitSvg(next));
  }

  // src/shared/like-ranking.ts の formatLikeCount と同じ
  function formatLikeCount(value) {
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num)) {
      return '0';
    }
    const abs = Math.max(0, Math.trunc(Math.abs(num)));
    return String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  }

  function entryKey(entry) {
    const id = String(entry?.uniqueId ?? '')
      .replace(/^@/, '')
      .trim();
    if (id) {
      return `id:${id.toLowerCase()}`;
    }
    const name = String(entry?.nickname ?? '').trim();
    return name ? `name:${name.toLowerCase()}` : '';
  }

  function nameColorIndexLocal(uniqueId, nickname) {
    const id = String(uniqueId ?? '')
      .replace(/^@/, '')
      .trim()
      .toLowerCase();
    const key = id || String(nickname ?? '').trim().toLowerCase();
    if (!key) {
      return 0;
    }
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) {
      hash = (hash * 31 + key.charCodeAt(i)) | 0;
    }
    return Math.abs(hash) % DEFAULT_NAME_COLORS.length;
  }

  function normalizeNameColors(raw) {
    if (window.OverlayNameColors?.normalizeNameColors) {
      return window.OverlayNameColors.normalizeNameColors(raw);
    }
    const list = Array.isArray(raw) ? raw : [];
    return DEFAULT_NAME_COLORS.map((def, index) => {
      const candidate = list[index];
      return typeof candidate === 'string' && /^#[0-9a-fA-F]{6}$/.test(candidate)
        ? candidate.toLowerCase()
        : def;
    });
  }

  function sameNameColors(left, right) {
    if (window.OverlayNameColors?.sameNameColors) {
      return window.OverlayNameColors.sameNameColors(left, right);
    }
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((color, index) => color === right[index]);
  }

  function nameColorForUser(uniqueId, nickname) {
    if (window.OverlayNameColors?.nameColorForUser) {
      return window.OverlayNameColors.nameColorForUser(uniqueId, nickname, nameColors);
    }
    const colors =
      nameColors.length === DEFAULT_NAME_COLORS.length ? nameColors : [...DEFAULT_NAME_COLORS];
    return colors[nameColorIndexLocal(uniqueId, nickname)];
  }

  function paintNameColor(el, color) {
    if (!(el instanceof HTMLElement)) {
      return;
    }
    if (!color) {
      el.style.removeProperty('color');
      el.style.removeProperty('-webkit-text-fill-color');
      return;
    }
    el.style.setProperty('color', color, 'important');
    el.style.setProperty('-webkit-text-fill-color', color, 'important');
  }

  function applyNameColorSettings(message) {
    let changed = false;
    if (typeof message?.nameColorEnabled === 'boolean') {
      if (message.nameColorEnabled !== nameColorEnabled) {
        nameColorEnabled = message.nameColorEnabled;
        changed = true;
      }
    }
    if (Array.isArray(message?.nameColors)) {
      const next = normalizeNameColors(message.nameColors);
      if (!sameNameColors(next, nameColors)) {
        nameColors = next;
        changed = true;
      }
    }
    return changed;
  }

  function normalizeRankingMotion(value) {
    return value === 'soft' || value === 'emphasis' ? value : 'slide';
  }

  function applyRankingMotionSettings(message) {
    let changed = false;
    if (message.rankingMotion !== undefined) {
      const next = normalizeRankingMotion(message.rankingMotion);
      if (next !== rankingMotion) {
        rankingMotion = next;
        changed = true;
      }
    }
    if (message.rankingMotionMs !== undefined) {
      const ms = Number(message.rankingMotionMs);
      const next = Number.isFinite(ms) ? Math.max(120, Math.trunc(ms)) : DEFAULT_RANKING_MOTION_MS;
      if (next !== rankingMotionMs) {
        rankingMotionMs = next;
        changed = true;
      }
    } else if (message.rankingMotionSpeed !== undefined) {
      const speed = Number(message.rankingMotionSpeed);
      const map = { 1: 720, 2: 480, 3: 320 };
      const next = map[speed] || DEFAULT_RANKING_MOTION_MS;
      if (next !== rankingMotionMs) {
        rankingMotionMs = next;
        changed = true;
      }
    }
    if (changed) {
      paintLook();
    }
    return changed;
  }

  function applyLikesLook(raw) {
    if (!raw || typeof raw !== 'object') {
      return false;
    }
    const next = {
      theme: typeof raw.theme === 'string' ? raw.theme : DEFAULT_LIKES_LOOK.theme,
      fontFamily:
        typeof raw.fontFamily === 'string' ? raw.fontFamily : DEFAULT_LIKES_LOOK.fontFamily,
      fontCss:
        typeof raw.fontCss === 'string' && raw.fontCss
          ? raw.fontCss
          : DEFAULT_LIKES_LOOK.fontCss,
      fontSize: Number.isFinite(Number(raw.fontSize))
        ? Math.trunc(Number(raw.fontSize))
        : DEFAULT_LIKES_LOOK.fontSize,
      bgOpacity: Number.isFinite(Number(raw.bgOpacity))
        ? Math.trunc(Number(raw.bgOpacity))
        : DEFAULT_LIKES_LOOK.bgOpacity,
      showAvatar: raw.showAvatar !== false,
      avatarSize: Number.isFinite(Number(raw.avatarSize))
        ? Math.trunc(Number(raw.avatarSize))
        : DEFAULT_LIKES_LOOK.avatarSize,
      itemRadius: Number.isFinite(Number(raw.itemRadius))
        ? Math.trunc(Number(raw.itemRadius))
        : DEFAULT_LIKES_LOOK.itemRadius,
      rowGap: Number.isFinite(Number(raw.rowGap))
        ? Math.trunc(Number(raw.rowGap))
        : DEFAULT_LIKES_LOOK.rowGap,
      panelWidth: Number.isFinite(Number(raw.panelWidth))
        ? Math.trunc(Number(raw.panelWidth))
        : DEFAULT_LIKES_LOOK.panelWidth,
      showUnit: raw.showUnit !== false,
      neonHue: Number.isFinite(Number(raw.neonHue))
        ? Math.trunc(Number(raw.neonHue))
        : DEFAULT_LIKES_LOOK.neonHue,
    };
    const same =
      likesLook.theme === next.theme &&
      likesLook.fontCss === next.fontCss &&
      likesLook.fontSize === next.fontSize &&
      likesLook.bgOpacity === next.bgOpacity &&
      likesLook.showAvatar === next.showAvatar &&
      likesLook.avatarSize === next.avatarSize &&
      likesLook.itemRadius === next.itemRadius &&
      likesLook.rowGap === next.rowGap &&
      likesLook.panelWidth === next.panelWidth &&
      likesLook.showUnit === next.showUnit &&
      likesLook.neonHue === next.neonHue;
    likesLook = next;
    paintLook();
    return !same;
  }

  function paintListLook(target) {
    if (!(target instanceof HTMLOListElement)) {
      return;
    }
    const theme = ['standard', 'luxury', 'compact', 'neon', 'minimal'].includes(likesLook.theme)
      ? likesLook.theme
      : 'standard';
    target.className = `likes-list likes-list--${theme}`;
    target.classList.toggle('likes-list--hide-avatar', !likesLook.showAvatar);
    target.classList.toggle('likes-list--hide-unit', !likesLook.showUnit);
    target.style.setProperty('--likes-font', likesLook.fontCss || DEFAULT_LIKES_LOOK.fontCss);
    target.style.setProperty('--likes-font-size', `${likesLook.fontSize}px`);
    target.style.setProperty('--likes-bg-alpha', `${likesLook.bgOpacity}%`);
    target.style.setProperty('--likes-avatar-size', `${likesLook.avatarSize}px`);
    target.style.setProperty('--likes-item-radius', `${likesLook.itemRadius}px`);
    target.style.setProperty('--likes-row-gap', `${likesLook.rowGap}px`);
    target.style.setProperty('--likes-panel-width', `${likesLook.panelWidth}px`);
    target.style.setProperty('--likes-neon-hue', String(likesLook.neonHue));
    target.style.setProperty('--ranking-motion-ms', `${rankingMotionMs}ms`);
    target.dataset.rankingMotion = rankingMotion;
  }

  function paintBoardTitle(boardEl, unitMode) {
    if (!(boardEl instanceof HTMLElement)) {
      return;
    }
    const title = boardEl.querySelector('.likes-board-title');
    if (!(title instanceof HTMLElement)) {
      return;
    }
    title.style.setProperty('--likes-font', likesLook.fontCss || DEFAULT_LIKES_LOOK.fontCss);
    title.style.setProperty('--likes-font-size', `${likesLook.fontSize}px`);
    title.style.setProperty('--likes-bg-alpha', `${likesLook.bgOpacity}%`);
    title.style.setProperty('--likes-item-radius', `${likesLook.itemRadius}px`);
    title.style.setProperty('--likes-neon-hue', String(likesLook.neonHue));
    const unitHost = title.querySelector('.likes-board-title__unit');
    if (!(unitHost instanceof HTMLElement)) {
      return;
    }
    let unit = unitHost.querySelector('.likes-unit');
    if (!(unit instanceof HTMLElement)) {
      unit = document.createElement('span');
      unitHost.replaceChildren(unit);
    }
    paintRankingUnit(unit, unitMode);
  }

  function paintBoardShell(boardEl, unitMode) {
    if (!(boardEl instanceof HTMLElement)) {
      return;
    }
    const theme = ['standard', 'luxury', 'compact', 'neon', 'minimal'].includes(likesLook.theme)
      ? likesLook.theme
      : 'standard';
    boardEl.classList.add('likes-board');
    for (const name of ['standard', 'luxury', 'compact', 'neon', 'minimal']) {
      boardEl.classList.toggle(`likes-board--${name}`, name === theme);
    }
    paintBoardTitle(boardEl, unitMode);
  }

  function paintLook() {
    paintListLook(likesBoardState.listEl);
    paintListLook(diamondsBoardState.listEl);
    paintBoardShell(boardLikesEl, 'likes');
    paintBoardShell(boardDiamondsEl, 'diamonds');
    if (boardsEl instanceof HTMLElement) {
      boardsEl.style.setProperty('--likes-font-size', `${likesLook.fontSize}px`);
      boardsEl.style.setProperty('--likes-panel-width', `${likesLook.panelWidth}px`);
      boardsEl.style.setProperty('--likes-font', likesLook.fontCss || DEFAULT_LIKES_LOOK.fontCss);
      boardsEl.style.setProperty('--likes-bg-alpha', `${likesLook.bgOpacity}%`);
      boardsEl.style.setProperty('--likes-item-radius', `${likesLook.itemRadius}px`);
      boardsEl.style.setProperty('--likes-neon-hue', String(likesLook.neonHue));
    }
    if (rootEl instanceof HTMLElement) {
      const theme = ['standard', 'luxury', 'compact', 'neon', 'minimal'].includes(likesLook.theme)
        ? likesLook.theme
        : 'standard';
      rootEl.dataset.theme = theme;
    }
  }

  function rankClass(index) {
    if (index === 0) {
      return 'likes-row likes-row--1';
    }
    if (index === 1) {
      return 'likes-row likes-row--2';
    }
    if (index === 2) {
      return 'likes-row likes-row--3';
    }
    return 'likes-row likes-row--rest';
  }

  function cancelCountTweens() {
    for (const id of countTweenByKey.values()) {
      window.cancelAnimationFrame(id);
    }
    countTweenByKey.clear();
  }

  function clearRowMotionStyles(row) {
    if (!(row instanceof HTMLElement)) {
      return;
    }
    row.style.transition = 'none';
    row.style.transform = '';
    row.style.opacity = '';
    row.style.position = '';
    row.style.left = '';
    row.style.top = '';
    row.style.width = '';
    row.style.margin = '';
    row.style.zIndex = '';
    row.classList.remove(
      'likes-row--enter',
      'likes-row--leave',
      'likes-row--soft',
      'likes-row--flash',
      'likes-row--flip',
    );
    // インライン transition:none を残すと次の FLIP が動かない
    void row.offsetWidth;
    row.style.removeProperty('transition');
  }

  function removeLeavingRows() {
    if (!(listEl instanceof HTMLOListElement)) {
      return;
    }
    for (const child of [...listEl.children]) {
      if (child instanceof HTMLElement && child.classList.contains('likes-row--leave')) {
        child.remove();
      }
    }
  }

  function finishInFlightMotion() {
    const board = currentBoard();
    board.motionGen += 1;
    motionGen = board.motionGen;
    cancelCountTweens();
    // 退場中の行は rowByKey 外。世代が進んだら必ず落とす
    removeLeavingRows();
    for (const row of board.rowByKey.values()) {
      clearRowMotionStyles(row);
    }
  }

  function avatarSrcMatches(img, url) {
    if (!(img instanceof HTMLImageElement) || !url) {
      return false;
    }
    const attr = img.getAttribute('src') || '';
    if (attr === url) {
      return true;
    }
    try {
      return new URL(attr, location.href).href === new URL(url, location.href).href;
    } catch {
      return false;
    }
  }

  function setAvatar(row, entry) {
    const existing = row.querySelector('.likes-avatar');
    if (!likesLook.showAvatar) {
      if (existing) {
        existing.remove();
      }
      return;
    }
    if (entry.avatarUrl) {
      let avatar = existing instanceof HTMLImageElement ? existing : null;
      if (!avatar) {
        if (existing) {
          existing.remove();
        }
        avatar = document.createElement('img');
        avatar.className = 'likes-avatar';
        avatar.alt = '';
        avatar.decoding = 'async';
        avatar.loading = 'lazy';
        avatar.addEventListener('error', () => {
          const ph = document.createElement('span');
          ph.className = 'likes-avatar likes-avatar--empty';
          avatar.replaceWith(ph);
        });
        const rank = row.querySelector('.likes-rank');
        if (rank) {
          rank.after(avatar);
        } else {
          row.prepend(avatar);
        }
      }
      if (!avatarSrcMatches(avatar, entry.avatarUrl)) {
        avatar.src = entry.avatarUrl;
      }
      return;
    }
    if (existing && existing.classList.contains('likes-avatar--empty')) {
      return;
    }
    if (existing) {
      existing.remove();
    }
    const ph = document.createElement('span');
    ph.className = 'likes-avatar likes-avatar--empty';
    const rank = row.querySelector('.likes-rank');
    if (rank) {
      rank.after(ph);
    } else {
      row.prepend(ph);
    }
  }

  function createRow(entry, index) {
    const row = document.createElement('li');
    row.className = rankClass(index);
    row.dataset.key = entryKey(entry);
    row.dataset.rank = String(index);
    row.dataset.count = String(entry.count);

    const rank = document.createElement('span');
    rank.className = 'likes-rank';
    rank.textContent = String(index + 1);
    rank.setAttribute('aria-label', `${index + 1}位`);
    row.append(rank);

    setAvatar(row, entry);

    const name = document.createElement('span');
    name.className = 'likes-name';
    name.textContent = entry.nickname || entry.uniqueId || '—';
    if (nameColorEnabled) {
      paintNameColor(name, nameColorForUser(entry.uniqueId, entry.nickname));
    }

    const countWrap = document.createElement('span');
    countWrap.className = 'likes-count-wrap';
    const count = document.createElement('span');
    count.className = 'likes-count';
    count.textContent = formatLikeCount(entry.count);
    countWrap.append(count);
    if (likesLook.showUnit) {
      const unit = document.createElement('span');
      paintRankingUnit(unit, rankingMode);
      countWrap.append(unit);
    }

    const main = document.createElement('div');
    main.className = 'likes-main';
    main.append(name, countWrap);
    row.append(main);
    return row;
  }

  function updateRowContent(row, entry, index, options) {
    const animate = options?.animate !== false;
    const emphasize = options?.emphasize === true;
    const prevRank = Number(row.dataset.rank);
    const prevCount = Number(row.dataset.count);
    row.className = rankClass(index);
    row.dataset.rank = String(index);
    row.dataset.count = String(entry.count);

    const rank = row.querySelector('.likes-rank');
    if (rank instanceof HTMLElement) {
      rank.textContent = String(index + 1);
      rank.setAttribute('aria-label', `${index + 1}位`);
    }

    setAvatar(row, entry);

    const name = row.querySelector('.likes-name');
    if (name instanceof HTMLElement) {
      name.textContent = entry.nickname || entry.uniqueId || '—';
      if (nameColorEnabled) {
        paintNameColor(name, nameColorForUser(entry.uniqueId, entry.nickname));
      } else {
        paintNameColor(name, '');
      }
    }

    let count = row.querySelector('.likes-count');
    if (!(count instanceof HTMLElement)) {
      const wrap = row.querySelector('.likes-count-wrap') || document.createElement('span');
      wrap.className = 'likes-count-wrap';
      count = document.createElement('span');
      count.className = 'likes-count';
      wrap.replaceChildren(count);
    if (!wrap.parentElement) {
      const main = row.querySelector('.likes-main');
      if (main instanceof HTMLElement) {
        main.append(wrap);
      } else {
        row.append(wrap);
      }
    }
    }

    let unit = row.querySelector('.likes-unit');
    if (likesLook.showUnit) {
      if (!(unit instanceof HTMLElement)) {
        unit = document.createElement('span');
        count.parentElement?.append(unit);
      }
      paintRankingUnit(unit, rankingMode);
    } else if (unit) {
      unit.remove();
    }

    if (
      emphasize &&
      animate &&
      Number.isFinite(prevRank) &&
      index < prevRank &&
      rankingMotion === 'emphasis'
    ) {
      row.classList.remove('likes-row--flash');
      // reflow でアニメ再発火
      void row.offsetWidth;
      row.classList.add('likes-row--flash');
      window.setTimeout(() => {
        row.classList.remove('likes-row--flash');
      }, rankingMotionMs);
    }

    if (
      emphasize &&
      animate &&
      rankingMotion === 'emphasis' &&
      Number.isFinite(prevCount) &&
      prevCount !== entry.count
    ) {
      tweenCount(row.dataset.key || '', count, prevCount, entry.count);
    } else {
      count.textContent = formatLikeCount(entry.count);
    }
  }

  function tweenCount(key, el, from, to) {
    if (!(el instanceof HTMLElement) || !key) {
      return;
    }
    const board = currentBoard();
    const tweens = board.countTweenByKey;
    const prev = tweens.get(key);
    if (prev) {
      window.cancelAnimationFrame(prev);
    }
    const start = performance.now();
    const duration = Math.max(120, rankingMotionMs);
    const gen = board.motionGen;
    const step = (now) => {
      if (gen !== board.motionGen) {
        return;
      }
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) * (1 - t);
      const value = Math.round(from + (to - from) * eased);
      el.textContent = formatLikeCount(value);
      if (t < 1) {
        tweens.set(key, window.requestAnimationFrame(step));
      } else {
        tweens.delete(key);
        el.textContent = formatLikeCount(to);
      }
    };
    tweens.set(key, window.requestAnimationFrame(step));
  }

  function captureTops() {
    /** @type {Map<string, number>} */
    const map = new Map();
    for (const [key, row] of rowByKey) {
      map.set(key, row.getBoundingClientRect().top);
    }
    return map;
  }

  function reconcileRows(nextEntries, options) {
    if (!(listEl instanceof HTMLOListElement)) {
      return;
    }
    // ボード切替後も、この表の motionGen / Map をタイムアウトが参照する
    const board = currentBoard();
    const boardListEl = board.listEl;
    const boardRows = board.rowByKey;
    paintLook();
    const animate = options?.animate !== false && !prefersReducedMotion();
    finishInFlightMotion();
    const gen = board.motionGen;

    if (!enabled || nextEntries.length === 0) {
      for (const row of [...boardRows.values()]) {
        row.remove();
      }
      boardRows.clear();
      boardListEl.hidden = true;
      return;
    }
    boardListEl.hidden = false;

    const firstTops = animate ? captureTops() : new Map();
    const nextKeys = new Set();
    const leaving = [];

    for (const [key, row] of boardRows) {
      const still = nextEntries.some((entry) => entryKey(entry) === key);
      if (!still) {
        leaving.push({ key, row });
      }
    }

    // 位置はまとめて測ってから absolute 化（1件ずつ外すと後続の offset がずれる）
    const leavePins = leaving.map(({ key, row }) => ({
      key,
      row,
      top: row.offsetTop,
      left: row.offsetLeft,
      width: row.offsetWidth,
    }));
    for (const { key, row, top, left, width } of leavePins) {
      boardRows.delete(key);
      if (!animate) {
        row.remove();
        continue;
      }
      // フローから外して FLIP の First/Last をずらさない
      row.style.position = 'absolute';
      row.style.top = `${top}px`;
      row.style.left = `${left}px`;
      row.style.width = `${width}px`;
      row.style.margin = '0';
      row.style.zIndex = '0';
      void row.offsetWidth;
      row.classList.add('likes-row--leave');
      const onEnd = () => {
        // 世代が変わっていても必ず外す（残ると幽霊行になる）
        row.remove();
      };
      row.addEventListener('transitionend', onEnd, { once: true });
      window.setTimeout(onEnd, rankingMotionMs + 80);
    }

    const fragment = document.createDocumentFragment();
    const entering = [];
    const softChanged = [];
    nextEntries.forEach((entry, index) => {
      const key = entryKey(entry);
      if (!key) {
        return;
      }
      nextKeys.add(key);
      let row = boardRows.get(key);
      if (!row) {
        row = createRow(entry, index);
        boardRows.set(key, row);
        entering.push(row);
      } else {
        const prevRank = Number(row.dataset.rank);
        const prevCount = Number(row.dataset.count);
        const changed =
          prevRank !== index || (Number.isFinite(prevCount) && prevCount !== entry.count);
        updateRowContent(row, entry, index, {
          animate,
          emphasize: rankingMotion === 'emphasis',
        });
        if (changed) {
          softChanged.push(row);
        }
      }
      fragment.append(row);
    });
    boardListEl.append(fragment);

    if (!animate) {
      for (const row of entering) {
        row.classList.remove('likes-row--enter', 'likes-row--soft');
      }
      return;
    }

    if (rankingMotion === 'soft') {
      for (const row of entering) {
        row.classList.add('likes-row--enter', 'likes-row--soft');
        window.setTimeout(() => {
          if (gen === board.motionGen) {
            row.classList.remove('likes-row--enter', 'likes-row--soft');
          }
        }, rankingMotionMs + 40);
      }
      for (const row of softChanged) {
        row.classList.add('likes-row--soft');
        window.setTimeout(() => {
          if (gen === board.motionGen) {
            row.classList.remove('likes-row--soft');
          }
        }, rankingMotionMs + 40);
      }
      return;
    }

    // slide / emphasis: FLIP
    const lastTops = captureTops();
    for (const [key, row] of boardRows) {
      if (!nextKeys.has(key)) {
        continue;
      }
      const first = firstTops.get(key);
      const last = lastTops.get(key);
      if (first === undefined || last === undefined) {
        if (entering.includes(row)) {
          row.classList.add('likes-row--enter');
          window.setTimeout(() => {
            if (gen === board.motionGen) {
              row.classList.remove('likes-row--enter');
            }
          }, rankingMotionMs + 40);
        }
        continue;
      }
      const dy = first - last;
      if (Math.abs(dy) < 0.5) {
        continue;
      }
      row.classList.add('likes-row--flip');
      row.style.transform = `translateY(${dy}px)`;
      row.style.transition = 'none';
      void row.offsetWidth;
      row.style.transition = '';
      row.style.transform = '';
      const clearFlip = () => {
        if (gen === board.motionGen) {
          row.classList.remove('likes-row--flip');
        }
      };
      row.addEventListener('transitionend', clearFlip, { once: true });
      window.setTimeout(clearFlip, rankingMotionMs + 80);
    }
    for (const row of entering) {
      row.classList.add('likes-row--enter');
      window.setTimeout(() => {
        if (gen === board.motionGen) {
          row.classList.remove('likes-row--enter');
        }
      }, rankingMotionMs + 40);
    }
  }

  function renderImmediate() {
    syncBoardShell(rankingMode);
    if (isBothMode(rankingMode)) {
      withBoard(likesBoardState, 'likes', () => {
        reconcileRows(entries, { animate: false });
      });
      withBoard(diamondsBoardState, 'diamonds', () => {
        reconcileRows(diamondsBoardState.entries, { animate: false });
      });
      return;
    }
    const board = rankingMode === 'diamonds' ? diamondsBoardState : likesBoardState;
    withBoard(board, rankingMode === 'diamonds' ? 'diamonds' : 'likes', () => {
      reconcileRows(entries, { animate: false });
    });
  }

  function clearRankingPollWait() {
    if (pollTimer) {
      window.clearTimeout(pollTimer);
      pollTimer = 0;
    }
    pollHoldPayload = null;
  }

  function rankingPollMs() {
    const sec = isEmbed ? embedLikePollSec : streamLikePollSec;
    const clamped = Number.isFinite(sec) ? Math.min(300, Math.max(1, Math.trunc(sec))) : 30;
    return clamped * 1000;
  }

  function rankingUsesPoll() {
    if (isPreview) {
      return false;
    }
    // 両方モードはダイヤ即時のためクライアント側で待たない（サーバーがいいねを間引く）
    if (isEmbed) {
      if (isBothMode(embedRankingMode) || embedRankingMode === 'diamonds') {
        return false;
      }
      return embedLikeSyncMode === 'poll';
    }
    if (isBothMode(rankingMode) || rankingMode === 'diamonds') {
      return false;
    }
    return streamLikeSyncMode === 'poll';
  }

  function noteRankingSchedule(payload) {
    if (isEmbed || !payload) {
      return;
    }
    rankingMode = normalizeRankingMode(payload.mode);
    if (payload.likeSyncMode === 'poll' || payload.likeSyncMode === 'live') {
      streamLikeSyncMode = payload.likeSyncMode;
    }
    const sec = Number(payload.likePollSec);
    if (Number.isFinite(sec)) {
      streamLikePollSec = Math.min(300, Math.max(1, Math.trunc(sec)));
    }
  }

  function flushRankingPoll() {
    pollTimer = 0;
    if (!pollHoldPayload) {
      return;
    }
    const payload = pollHoldPayload;
    pollHoldPayload = null;
    pollAppliedAt = Date.now();
    applyRanking(payload);
  }

  function deliverRanking(payload) {
    if (!payload || payload.previewMotion === true || !rankingUsesPoll()) {
      clearRankingPollWait();
      pollAppliedAt = Date.now();
      applyRanking(payload);
      return;
    }
    pollHoldPayload = payload;
    const wait = pollAppliedAt === 0 ? 0 : rankingPollMs() - (Date.now() - pollAppliedAt);
    if (wait <= 0) {
      flushRankingPoll();
      return;
    }
    if (!pollTimer) {
      pollTimer = window.setTimeout(flushRankingPoll, wait);
    }
  }

  function mapRankingEntries(raw, metric, useEmbed, sort) {
    const list = Array.isArray(raw) ? raw : [];
    const mapped = list
      .map((item) => {
        const fromCount =
          typeof item?.count === 'number' && Number.isFinite(item.count)
            ? Math.max(0, Math.trunc(item.count))
            : null;
        const fromLegacy =
          typeof item?.likeCount === 'number' && Number.isFinite(item.likeCount)
            ? Math.max(0, Math.trunc(item.likeCount))
            : 0;
        const likes =
          typeof item?.likes === 'number' && Number.isFinite(item.likes)
            ? Math.max(0, Math.trunc(item.likes))
            : null;
        const diamonds =
          typeof item?.diamonds === 'number' && Number.isFinite(item.diamonds)
            ? Math.max(0, Math.trunc(item.diamonds))
            : null;
        let count;
        if (useEmbed) {
          count =
            (metric === 'diamonds' ? diamonds : likes) ?? fromCount ?? fromLegacy;
        } else if (fromCount != null) {
          // 配信は count が正。likes/diamonds=0 で上書きしない
          count = fromCount;
        } else if (metric === 'diamonds' && diamonds != null) {
          count = diamonds;
        } else if (metric === 'likes' && likes != null) {
          count = likes;
        } else {
          count = fromLegacy;
        }
        return {
          uniqueId: typeof item?.uniqueId === 'string' ? item.uniqueId : '',
          nickname: typeof item?.nickname === 'string' ? item.nickname : '',
          count,
          avatarUrl: typeof item?.avatarUrl === 'string' ? item.avatarUrl.trim() : '',
        };
      })
      .filter((item) => item.count > 0 && (item.uniqueId || item.nickname));
    if (sort) {
      mapped.sort(
        (left, right) => right.count - left.count || left.uniqueId.localeCompare(right.uniqueId),
      );
    }
    return mapped;
  }

  function applyRanking(payload) {
    if (!payload || typeof payload !== 'object') {
      return;
    }
    lastRankingPayload = payload;
    const useEmbed =
      isEmbed &&
      (embedRankingMode === 'likes' ||
        embedRankingMode === 'diamonds' ||
        isBothMode(embedRankingMode));
    enabled = useEmbed ? embedRankingEnabled : payload.enabled !== false;
    rankingMode = useEmbed
      ? normalizeRankingMode(embedRankingMode)
      : normalizeRankingMode(payload.mode);
    const capSource = useEmbed && embedRankingMax > 0 ? embedRankingMax : payload.max;
    const cap =
      typeof capSource === 'number' && Number.isFinite(capSource)
        ? Math.min(10, Math.max(1, Math.trunc(capSource)))
        : 10;
    const both = isBothMode(rankingMode);
    if (!enabled) {
      withBoard(likesBoardState, 'likes', () => {
        entries = [];
        reconcileRows(entries, { animate: true });
      });
      withBoard(diamondsBoardState, 'diamonds', () => {
        entries = [];
        reconcileRows(entries, { animate: true });
      });
      // オフのときは見出しだけ残さない
      syncBoardShell(rankingMode, false);
      return;
    }
    syncBoardShell(rankingMode, true);
    if (both) {
      const likesEntries = mapRankingEntries(payload.entries, 'likes', useEmbed, useEmbed).slice(
        0,
        cap,
      );
      // 欠けるときはいいね表を流用せず空にする（誤ったダイヤ順位を出さない）
      const diamondRaw = Array.isArray(payload.diamondsEntries) ? payload.diamondsEntries : [];
      const diamondEntries = mapRankingEntries(
        diamondRaw,
        'diamonds',
        useEmbed,
        true,
      ).slice(0, cap);
      withBoard(likesBoardState, 'likes', () => {
        entries = likesEntries;
        reconcileRows(entries, { animate: true });
      });
      withBoard(diamondsBoardState, 'diamonds', () => {
        entries = diamondEntries;
        reconcileRows(entries, { animate: true });
      });
      return;
    }
    const metric = rankingMode === 'diamonds' ? 'diamonds' : 'likes';
    const board = metric === 'diamonds' ? diamondsBoardState : likesBoardState;
    const other = metric === 'diamonds' ? likesBoardState : diamondsBoardState;
    const nextEntries = mapRankingEntries(
      payload.entries,
      metric,
      useEmbed,
      useEmbed || metric === 'diamonds',
    ).slice(0, cap);
    withBoard(other, other === diamondsBoardState ? 'diamonds' : 'likes', () => {
      entries = [];
      reconcileRows(entries, { animate: false });
    });
    withBoard(board, metric, () => {
      entries = nextEntries;
      reconcileRows(entries, { animate: true });
    });
  }

  function handleMessage(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object') {
      return;
    }
    if (message.kind === 'hello') {
      if (isEmbed) {
        return;
      }
      let lookChanged = applyNameColorSettings(message);
      if (message.likesLook && applyLikesLook(message.likesLook)) {
        lookChanged = true;
      }
      applyRankingMotionSettings(message);
      // 見た目・動き設定だけ。順位データは動かさない
      if (lookChanged) {
        paintLook();
        repaintRankingRows();
      } else {
        paintLook();
      }
      return;
    }
    if ((message.kind === 'ranking' || message.kind === 'like-ranking') && message.payload) {
      if (isPreview) {
        return;
      }
      noteRankingSchedule(message.payload);
      deliverRanking(message.payload);
    }
  }

  const previewRankingRows = [
    { id: 's1', nickname: 'テストユーザー', likes: 12500, diamonds: 8800 },
    { id: 's2', nickname: 'あ', likes: 3800, diamonds: 4200 },
    { id: 's3', nickname: 'すごく長いニックネームのテストユーザーさん一二三四五', likes: 1450, diamonds: 2150 },
    { id: 's4', nickname: '🐱✨', likes: 890, diamonds: 980 },
    { id: 's5', nickname: 'みかん', likes: 420, diamonds: 560 },
    { id: 's6', nickname: 'たろう', likes: 220, diamonds: 310 },
    { id: 's7', nickname: 'はなこ', likes: 95, diamonds: 140 },
    { id: 's8', nickname: '🌟', likes: 60, diamonds: 75 },
    { id: 's9', nickname: 'ゆうき', likes: 35, diamonds: 40 },
    { id: 's10', nickname: 'りん', likes: 12, diamonds: 18 },
  ];
  let previewMax = 5;
  let previewMode = 'likes';
  let previewPhase = 0;
  let previewTimer = 0;

  function previewIntervalMs() {
    return Math.max(720, rankingMotionMs + 280);
  }

  function buildPreviewMetricEntries(metric, max, phase) {
    const base = previewRankingRows.slice(0, max);
    const countOf = (row) => (metric === 'diamonds' ? row.diamonds : row.likes);
    const safePhase = phase % Math.max(1, base.length);
    const counts = base.map(countOf);
    const rotated = counts.slice(safePhase).concat(counts.slice(0, safePhase));
    return base
      .map((row, index) => ({
        uniqueId: `ranking_sample_${row.id}`,
        nickname: row.nickname,
        count: rotated[index] ?? 0,
        likes: row.likes,
        diamonds: row.diamonds,
        avatarUrl: '/overlay/preview-avatar.svg',
      }))
      .sort((left, right) => right.count - left.count || left.uniqueId.localeCompare(right.uniqueId));
  }

  function buildPreviewRanking() {
    const max = Math.min(previewRankingRows.length, Math.max(1, previewMax));
    const phase = previewPhase;
    previewPhase += 1;
    if (isBothMode(previewMode)) {
      return {
        enabled: true,
        max,
        mode: previewMode,
        entries: buildPreviewMetricEntries('likes', max, phase),
        diamondsEntries: buildPreviewMetricEntries('diamonds', max, phase + 1),
      };
    }
    const metric = previewMode === 'diamonds' ? 'diamonds' : 'likes';
    return {
      enabled: true,
      max,
      mode: previewMode,
      entries: buildPreviewMetricEntries(metric, max, phase),
    };
  }

  function repaintBoardRows(board, unitMode) {
    withBoard(board, unitMode, () => {
      for (const [index, entry] of entries.entries()) {
        const row = rowByKey.get(entryKey(entry));
        if (row) {
          updateRowContent(row, entry, index, { animate: false, emphasize: false });
        }
      }
    });
  }

  function repaintRankingRows() {
    if (isBothMode(rankingMode) || isBothMode(previewMode)) {
      repaintBoardRows(likesBoardState, 'likes');
      repaintBoardRows(diamondsBoardState, 'diamonds');
      return;
    }
    const board = rankingMode === 'diamonds' ? diamondsBoardState : likesBoardState;
    repaintBoardRows(board, rankingMode === 'diamonds' ? 'diamonds' : 'likes');
  }

  function startPreviewRanking(immediate) {
    if (!isPreview) {
      return;
    }
    if (previewTimer) {
      window.clearTimeout(previewTimer);
      previewTimer = 0;
    }
    const tick = () => {
      try {
        applyRanking(buildPreviewRanking());
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.warn(`ランキングプレビューの更新に失敗しました: ${detail}`);
      }
      previewTimer = window.setTimeout(tick, previewIntervalMs());
    };
    if (immediate) {
      tick();
      return;
    }
    previewTimer = window.setTimeout(tick, previewIntervalMs());
  }

  function applyPreviewLook(message) {
    if (typeof message.backdrop === 'string' && message.backdrop) {
      document.documentElement.dataset.backdrop = message.backdrop;
    }
    applyNameColorSettings(message);
    if (message.look) {
      applyLikesLook(message.look);
    }
    applyRankingMotionSettings(message);
    paintLook();
    const nextMax = Number(message.max);
    const nextMode = normalizeRankingMode(message.mode);
    const maxChanged = Number.isFinite(nextMax) && Math.trunc(nextMax) !== previewMax;
    const modeChanged = nextMode !== previewMode;
    if (Number.isFinite(nextMax)) {
      previewMax = Math.min(10, Math.max(1, Math.trunc(nextMax)));
    }
    previewMode = nextMode;
    if (!previewTimer || maxChanged || modeChanged) {
      startPreviewRanking(true);
      return;
    }
    repaintRankingRows();
  }

  window.addEventListener('message', (event) => {
    if (!isPreview && !isEmbed) {
      return;
    }
    const message = event.data;
    if (!message || typeof message !== 'object' || message.kind !== 'ranking-look') {
      return;
    }
    try {
      if (isEmbed) {
        if (message.look) {
          applyLikesLook(message.look);
        }
        applyRankingMotionSettings(message);
        applyNameColorSettings(message);
        embedRankingMode = normalizeRankingMode(message.mode);
        const nextMax = Number(message.max);
        embedRankingMax = Number.isFinite(nextMax) ? Math.min(10, Math.max(1, Math.trunc(nextMax))) : 5;
        embedRankingEnabled = message.enabled !== false;
        embedLikeSyncMode = message.likeSyncMode === 'poll' ? 'poll' : 'live';
        const nextPoll = Number(message.likePollSec);
        embedLikePollSec = Number.isFinite(nextPoll) ? Math.min(300, Math.max(1, Math.trunc(nextPoll))) : 30;
        paintLook();
        if (lastRankingPayload) {
          deliverRanking(lastRankingPayload);
        }
        return;
      }
      applyPreviewLook(message);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn(`ランキングプレビューの見た目反映に失敗しました: ${detail}`);
    }
  });

  function connect() {
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const preview = isPreview ? '&preview=1' : '';
    socket = new WebSocket(`${proto}://${location.host}/overlay/ws?role=ranking${preview}`);
    socket.addEventListener('message', (event) => {
      handleMessage(String(event.data ?? ''));
    });
    socket.addEventListener('close', () => {
      if (reconnectTimer) {
        return;
      }
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = 0;
        connect();
      }, 1200);
    });
  }

  renderImmediate();
  connect();
  if (isPreview) {
    startPreviewRanking(true);
  }
})();
