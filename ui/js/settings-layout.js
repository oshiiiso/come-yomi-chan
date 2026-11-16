// src/shared/settings-layout.ts と同じ範囲。bundler が無いので UI 側にも置く。
const DEFAULT_SETTINGS_PREVIEW_PX = 380;
const MIN_SETTINGS_PREVIEW_PX = 240;
const MAX_SETTINGS_PREVIEW_PX = 1000;
const MIN_SETTINGS_FORM_PX = 280;

/** src/shared/settings-layout.ts の preferredSettingsPreviewPxForRanking と同じ */
function preferredSettingsPreviewPxForRanking(mode, panelWidth) {
  if (mode !== 'both-horizontal') {
    return null;
  }
  const parsed =
    typeof panelWidth === 'number' ? panelWidth : Number.parseInt(String(panelWidth ?? ''), 10);
  const panel = Number.isFinite(parsed) ? Math.round(parsed) : 420;
  const safePanel = Math.min(720, Math.max(240, panel));
  return safePanel * 2 + 12 + 48;
}

function clampSettingsPreviewPx(value, workspaceWidth = 0) {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  const fallback = DEFAULT_SETTINGS_PREVIEW_PX;
  const px = Number.isFinite(parsed) ? Math.round(parsed) : fallback;
  const absolute = Math.min(MAX_SETTINGS_PREVIEW_PX, Math.max(MIN_SETTINGS_PREVIEW_PX, px));
  if (workspaceWidth <= 0) {
    return absolute;
  }
  // 設定欄の最小幅を残せないときは横並びできない（狭い窓は CSS で縦積み）
  const maxByWindow = workspaceWidth - MIN_SETTINGS_FORM_PX;
  if (maxByWindow < MIN_SETTINGS_PREVIEW_PX) {
    return absolute;
  }
  const max = Math.min(MAX_SETTINGS_PREVIEW_PX, maxByWindow);
  return Math.min(max, Math.max(MIN_SETTINGS_PREVIEW_PX, px));
}
