export const DEFAULT_SETTINGS_PREVIEW_PX = 380;
export const MIN_SETTINGS_PREVIEW_PX = 240;
/** ランキング両方（横）でパネル2枚分が見えるよう広め */
export const MAX_SETTINGS_PREVIEW_PX = 1000;
export const MIN_SETTINGS_FORM_PX = 280;

/** 両方（横）のとき、プレビューに欲しい幅。不要なら null */
export function preferredSettingsPreviewPxForRanking(
  mode: unknown,
  panelWidth: unknown,
): number | null {
  if (mode !== 'both-horizontal') {
    return null;
  }
  const parsed =
    typeof panelWidth === 'number' ? panelWidth : Number.parseInt(String(panelWidth ?? ''), 10);
  const panel = Number.isFinite(parsed) ? Math.round(parsed) : 420;
  const safePanel = Math.min(720, Math.max(240, panel));
  // 表2つ + 隙間 + プレビュー余白
  return safePanel * 2 + 12 + 48;
}

export function clampSettingsPreviewPx(value: unknown, workspaceWidth = 0): number {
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
