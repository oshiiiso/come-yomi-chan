import type { SoundRef } from './sound-ref';
import { DEFAULT_GIFT_SOUND_REF, normalizeGiftSoundRef } from './sound-ref';

export type GiftNotifyMode = 'speak' | 'chime';
export type CommentNotifyMode = 'speak' | 'sound';
export type GiftChimeMatchMode = 'gift' | 'diamond';

export function normalizeCommentNotifyMode(raw: unknown): CommentNotifyMode {
  if (raw === 'sound' || raw === 'chime') {
    return 'sound';
  }
  return 'speak';
}

export interface GiftChimeDiamondBand {
  minDiamonds: number;
  /** null は上限なし */
  maxDiamonds: number | null;
  sound: SoundRef;
  volume: number;
}

export const MAX_GIFT_CHIME_DIAMOND_BANDS = 30;
export const DEFAULT_GIFT_CHIME_VOLUME = 100;
export const MAX_GIFT_CHIME_VOLUME = 200;
export const MAX_GIFT_CHIME_GAIN = MAX_GIFT_CHIME_VOLUME / DEFAULT_GIFT_CHIME_VOLUME;

export function normalizeGiftChimeVolume(raw: unknown): number {
  const parsed =
    typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? '').trim());
  if (!Number.isFinite(parsed)) {
    return DEFAULT_GIFT_CHIME_VOLUME;
  }
  return Math.max(0, Math.min(MAX_GIFT_CHIME_VOLUME, Math.round(parsed)));
}

export function normalizeGiftChimeVolumeById(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = String(key || '').trim();
    if (!id) {
      continue;
    }
    out[id] = normalizeGiftChimeVolume(value);
  }
  return out;
}

export function giftChimeVolumeForId(
  giftId: string | undefined,
  map: Record<string, number> | undefined,
): number {
  const id = String(giftId || '').trim();
  if (id && map && Object.prototype.hasOwnProperty.call(map, id)) {
    return normalizeGiftChimeVolume(map[id]);
  }
  return DEFAULT_GIFT_CHIME_VOLUME;
}

/** 個別ファイル音だけギフト別音量。テンプレ／共通音は commonVolume。 */
export function resolveGiftChimeVolume(params: {
  giftId?: string;
  byGiftIdSound?: Record<string, SoundRef>;
  byGiftIdVolume?: Record<string, number>;
  commonVolume?: number;
}): number {
  const id = String(params.giftId || '').trim();
  const custom = Boolean(id && params.byGiftIdSound?.[id]?.kind === 'file');
  if (custom) {
    return giftChimeVolumeForId(id, params.byGiftIdVolume);
  }
  return normalizeGiftChimeVolume(params.commonVolume);
}

/** 個別音が無いギフトの音量設定は捨てる（共通音量に寄せる）。 */
export function pruneGiftChimeVolumeById(
  byGiftIdVolume: Record<string, number> | undefined,
  byGiftIdSound: Record<string, SoundRef> | undefined,
): Record<string, number> {
  const volumes = normalizeGiftChimeVolumeById(byGiftIdVolume);
  const out: Record<string, number> = {};
  for (const [id, volume] of Object.entries(volumes)) {
    if (byGiftIdSound?.[id]?.kind === 'file') {
      out[id] = volume;
    }
  }
  return out;
}

/** 再生ゲイン。100 が等倍、200 で 2 倍。 */
export function giftChimeVolumeToGain(volume: unknown): number {
  return normalizeGiftChimeVolume(volume) / DEFAULT_GIFT_CHIME_VOLUME;
}

export function normalizeGiftNotifyMode(raw: unknown): GiftNotifyMode {
  return raw === 'chime' ? 'chime' : 'speak';
}

export function normalizeGiftChimeMatchMode(raw: unknown): GiftChimeMatchMode {
  return raw === 'diamond' ? 'diamond' : 'gift';
}

/** 旧設定の読み取り専用。保存時は常に gift に寄せる。 */
export function wasGiftChimeDiamondMatchMode(raw: unknown): boolean {
  return normalizeGiftChimeMatchMode(raw) === 'diamond';
}

export function defaultGiftChimeDiamondBand(fallback?: {
  sound?: SoundRef;
  volume?: number;
}): GiftChimeDiamondBand {
  return {
    minDiamonds: 1,
    maxDiamonds: null,
    sound: normalizeGiftSoundRef(fallback?.sound ?? DEFAULT_GIFT_SOUND_REF),
    volume: normalizeGiftChimeVolume(
      fallback?.volume ?? DEFAULT_GIFT_CHIME_VOLUME,
    ),
  };
}

/** 空なら 1〜上限なしの初期帯を1本入れる（音・音量は共通の音を引き継ぐ）。 */
export function ensureGiftChimeDiamondBands(
  raw: unknown,
  fallback?: { sound?: SoundRef; volume?: number },
): GiftChimeDiamondBand[] {
  const bands = normalizeGiftChimeDiamondBands(raw);
  return bands.length > 0 ? bands : [defaultGiftChimeDiamondBand(fallback)];
}

/** 旧ダイヤ数モード移行用。カタログ上のギフトをすべてオンにする。 */
export function enableAllGiftSpeakIds(
  current: Record<string, boolean> | undefined,
  giftIds: Iterable<unknown>,
): Record<string, boolean> {
  const out = normalizeGiftSpeakById(current);
  for (const raw of giftIds) {
    const id = String(raw ?? '').trim();
    if (id) {
      out[id] = true;
    }
  }
  return out;
}

/** 個別ファイル音が付いているギフトをオンにする（選択だけしてチェック忘れの救済）。 */
export function enableGiftSpeakIdsWithCustomSounds(
  current: Record<string, boolean> | undefined,
  byGiftIdSound: Record<string, SoundRef> | undefined,
): Record<string, boolean> {
  const out = normalizeGiftSpeakById(current);
  for (const [rawId, sound] of Object.entries(byGiftIdSound ?? {})) {
    const id = String(rawId || '').trim();
    if (id && sound?.kind === 'file') {
      out[id] = true;
    }
  }
  return out;
}

export function catalogGiftIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const id = String((item as { id?: unknown }).id ?? '').trim();
    if (!id || seen.has(id)) {
      continue;
    }
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** サウンドのときはアプリ本体だけ鳴らす（UI では選ばせない）。 */
export function normalizeGiftChimeDestinations(params: {
  mode: GiftNotifyMode;
  playApp: boolean;
  playOverlay: boolean;
}): { playApp: boolean; playOverlay: boolean } {
  if (params.mode === 'chime') {
    return { playApp: true, playOverlay: false };
  }
  return {
    playApp: Boolean(params.playApp),
    playOverlay: Boolean(params.playOverlay),
  };
}

export function normalizeGiftSpeakById(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = String(key || '').trim();
    // オプトイン: ON だけ残す。未登録は OFF
    if (!id || value !== true) {
      continue;
    }
    out[id] = true;
  }
  return out;
}

export function shouldSpeakGiftById(
  giftId: string | undefined,
  map: Record<string, boolean> | undefined,
): boolean {
  const id = String(giftId || '').trim();
  if (!id || !map) {
    return false;
  }
  return map[id] === true;
}

/**
 * 配信で初めて一覧に残ったギフトだけチェックをオンにする。
 * 個別の音ファイルは付けない（テンプレ音のまま）。
 * 既に一覧にあるギフトのオン／オフは変えない。
 */
export function enableIncomingGiftSpeak(params: {
  alreadyListed: boolean;
  keptInCatalog: boolean;
  giftId: string | undefined;
  speakByGiftId: Record<string, boolean> | undefined;
}): Record<string, boolean> | null {
  const id = String(params.giftId || '').trim();
  if (!id || params.alreadyListed || !params.keptInCatalog) {
    return null;
  }
  const current = params.speakByGiftId ?? {};
  if (current[id] === true) {
    return null;
  }
  return { ...current, [id]: true };
}

export function resolveGiftChimeSound(
  giftId: string | undefined,
  byGiftId: Record<string, SoundRef> | undefined,
  fallback: SoundRef | undefined,
): SoundRef {
  const id = String(giftId || '').trim();
  if (id && byGiftId?.[id]?.kind === 'file') {
    return normalizeGiftSoundRef(byGiftId[id]);
  }
  return normalizeGiftSoundRef(fallback ?? DEFAULT_GIFT_SOUND_REF);
}

/** 配信の giftId が一覧とずれても、名前＋ダイヤで同じギフトの ID を拾う */
export function giftChimeLookupIds(params: {
  giftId?: string;
  giftName?: string;
  diamondCount?: number;
  catalog?: Iterable<{
    id?: string;
    name?: string;
    sourceName?: string;
    diamondCount?: number;
  }>;
}): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  const push = (raw: unknown) => {
    const id = String(raw ?? '').trim();
    if (!id || seen.has(id)) {
      return;
    }
    seen.add(id);
    ids.push(id);
  };
  push(params.giftId);
  const name = String(params.giftName || '').trim();
  const diamonds = Math.max(0, Math.floor(Number(params.diamondCount) || 0));
  if (!name || !params.catalog) {
    return ids;
  }
  for (const gift of params.catalog) {
    const giftName = String(gift?.name || '').trim();
    const sourceName = String(gift?.sourceName || '').trim();
    if (giftName !== name && sourceName !== name) {
      continue;
    }
    const giftDiamonds = Math.max(0, Math.floor(Number(gift?.diamondCount) || 0));
    // 配信側にダイヤがあるときは同じダイヤだけ（0の一覧行へ誤結合しない）
    if (diamonds > 0 && giftDiamonds !== diamonds) {
      continue;
    }
    push(gift?.id);
  }
  return ids;
}

/**
 * ギフトサウンドの最終解決。
 * 有効チェック → 個別ファイル → ダイヤ帯 → 共通テンプレ。
 * requireEnabled=false のときは試し聞き用にチェックを見ない。
 */
export function resolveGiftChimePlayback(params: {
  giftId?: string;
  giftName?: string;
  diamondCount?: number;
  lookupIds?: string[];
  catalog?: Iterable<{
    id?: string;
    name?: string;
    sourceName?: string;
    diamondCount?: number;
  }>;
  speakByGiftId?: Record<string, boolean>;
  byGiftIdSound?: Record<string, SoundRef>;
  byGiftIdVolume?: Record<string, number>;
  bands?: GiftChimeDiamondBand[];
  commonSound?: SoundRef;
  commonVolume?: number;
  requireEnabled?: boolean;
}): { sound: SoundRef; volume: number } | null {
  const requireEnabled = params.requireEnabled !== false;
  const ids =
    Array.isArray(params.lookupIds) && params.lookupIds.length > 0
      ? params.lookupIds.map((id) => String(id || '').trim()).filter(Boolean)
      : giftChimeLookupIds({
          giftId: params.giftId,
          giftName: params.giftName,
          diamondCount: params.diamondCount,
          catalog: params.catalog,
        });
  const soundIds = requireEnabled
    ? ids.filter((id) => shouldSpeakGiftById(id, params.speakByGiftId))
    : ids;
  if (requireEnabled && soundIds.length === 0) {
    return null;
  }
  // 有効な ID の個別音だけ見る（別ギフトのオフ設定音を拾わない）
  for (const id of soundIds) {
    const custom = params.byGiftIdSound?.[id];
    if (custom?.kind === 'file') {
      return {
        sound: normalizeGiftSoundRef(custom),
        volume: giftChimeVolumeForId(id, params.byGiftIdVolume),
      };
    }
  }
  const band = findGiftChimeDiamondBand(
    params.diamondCount ?? 0,
    params.bands ?? [],
  );
  if (band) {
    const sound = resolveGiftChimeBandSound(band);
    if (!sound) {
      return null;
    }
    return {
      sound,
      volume: normalizeGiftChimeVolume(band.volume),
    };
  }
  return {
    sound: normalizeGiftSoundRef(params.commonSound ?? DEFAULT_GIFT_SOUND_REF),
    volume: normalizeGiftChimeVolume(params.commonVolume),
  };
}

function asBandInt(value: unknown): number | null {
  if (value === '' || value == null) {
    return null;
  }
  const parsed =
    typeof value === 'number' ? value : Number.parseInt(String(value).trim(), 10);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
    return null;
  }
  return Math.min(100000, parsed);
}

function asBandRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/**
 * 下限なし・上限なしの行は捨てる。
 * 下限なし・上限ありは下限 1。
 * 上限なしは maxDiamonds = null。
 * 逆転・重複は捨てる（ソート後、先に残した帯を優先）。
 */
export function normalizeGiftChimeDiamondBands(raw: unknown): GiftChimeDiamondBand[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const out: GiftChimeDiamondBand[] = [];
  for (const item of raw) {
    const record = asBandRecord(item);
    if (!record) {
      continue;
    }
    let min = asBandInt(record.minDiamonds ?? record.min);
    const max = asBandInt(record.maxDiamonds ?? record.max);
    if (min == null && max == null) {
      continue;
    }
    if (min == null) {
      min = 1;
    }
    if (max != null && max < min) {
      continue;
    }
    out.push({
      minDiamonds: min,
      maxDiamonds: max,
      sound: normalizeGiftSoundRef(record.sound),
      volume: normalizeGiftChimeVolume(record.volume),
    });
    if (out.length >= MAX_GIFT_CHIME_DIAMOND_BANDS) {
      break;
    }
  }

  out.sort((left, right) => {
    if (left.minDiamonds !== right.minDiamonds) {
      return left.minDiamonds - right.minDiamonds;
    }
    const leftMax = left.maxDiamonds ?? Number.POSITIVE_INFINITY;
    const rightMax = right.maxDiamonds ?? Number.POSITIVE_INFINITY;
    return leftMax - rightMax;
  });

  const cleaned: GiftChimeDiamondBand[] = [];
  for (const band of out) {
    if (cleaned.some((prev) => diamondBandsOverlap(prev, band))) {
      continue;
    }
    cleaned.push(band);
    if (cleaned.length >= MAX_GIFT_CHIME_DIAMOND_BANDS) {
      break;
    }
  }
  return cleaned;
}

export type GiftChimeBandIssue = 'overlap' | 'inverted';

export function validateGiftChimeDiamondBands(
  bands: GiftChimeDiamondBand[],
): { ok: true } | { ok: false; issue: GiftChimeBandIssue } {
  for (const band of bands) {
    if (band.maxDiamonds != null && band.maxDiamonds < band.minDiamonds) {
      return { ok: false, issue: 'inverted' };
    }
  }
  for (let i = 0; i < bands.length; i += 1) {
    for (let j = i + 1; j < bands.length; j += 1) {
      if (diamondBandsOverlap(bands[i], bands[j])) {
        return { ok: false, issue: 'overlap' };
      }
    }
  }
  return { ok: true };
}

export function diamondBandsOverlap(
  left: GiftChimeDiamondBand,
  right: GiftChimeDiamondBand,
): boolean {
  const leftMax = left.maxDiamonds ?? Number.POSITIVE_INFINITY;
  const rightMax = right.maxDiamonds ?? Number.POSITIVE_INFINITY;
  return left.minDiamonds <= rightMax && right.minDiamonds <= leftMax;
}

export function findGiftChimeDiamondBand(
  diamondCount: number,
  bands: GiftChimeDiamondBand[],
): GiftChimeDiamondBand | null {
  const count = Math.max(0, Math.floor(Number(diamondCount) || 0));
  for (const band of bands) {
    const max = band.maxDiamonds ?? Number.POSITIVE_INFINITY;
    if (count >= band.minDiamonds && count <= max) {
      return band;
    }
  }
  return null;
}

/** 帯の音がテンプレなら内蔵チャリン、ファイルなら帯の音。 */
export function resolveGiftChimeBandSound(
  band: GiftChimeDiamondBand | null | undefined,
): SoundRef | null {
  if (!band) {
    return null;
  }
  if (band.sound.kind === 'file') {
    return normalizeGiftSoundRef(band.sound);
  }
  return { ...DEFAULT_GIFT_SOUND_REF };
}

/**
 * 同じギフトの重複パケットだけ短時間で捨てる。
 * 別ギフトは間隔が短くても鳴らす。
 */
export function shouldAcceptGiftChime(params: {
  now: number;
  previousAt: number;
  previousKey: string;
  key: string;
  minGapMs?: number;
}): boolean {
  const gap = params.minGapMs ?? 300;
  if (
    params.key &&
    params.key === params.previousKey &&
    params.now - params.previousAt < gap
  ) {
    return false;
  }
  return true;
}

export function shouldPlayGiftChime(params: {
  playApp: boolean;
  playOverlay: boolean;
}): { playApp: boolean; playOverlay: boolean } {
  return {
    playApp: Boolean(params.playApp),
    playOverlay: Boolean(params.playOverlay),
  };
}
