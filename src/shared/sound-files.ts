import fs from 'fs';
import path from 'path';
import { getDataDir } from './app-paths';
import type { GiftChimeDiamondBand } from './gift-notify';
import { EVENT_SOUND_TYPES, type EventSoundMap } from './event-notify';
import {
  normalizeSoundFileName,
  SOUND_FILE_EXTENSIONS,
  type SoundRef,
} from './sound-ref';

const EVENT_SOUND_PLACE_LABEL: Record<(typeof EVENT_SOUND_TYPES)[number], string> = {
  follow: 'フォロー',
  share: 'シェア',
  superFan: 'スーパーファン',
  envelope: '宝箱',
  portal: 'ポータル',
  like: 'いいね',
  member: '入室',
};

const MAX_MISSING_SOUND_DETAILS = 8;

export function getSoundsDir(): string {
  const dir = path.join(getDataDir(), 'sounds');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function soundFilePath(fileName: string): string | null {
  const safe = normalizeSoundFileName(fileName);
  if (!safe) {
    return null;
  }
  return path.join(getSoundsDir(), safe);
}

export function listSoundFiles(): string[] {
  const dir = getSoundsDir();
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir)
    .filter((name) => normalizeSoundFileName(name))
    .sort((a, b) => a.localeCompare(b, 'ja'));
}

function addSoundRef(keep: Set<string>, sound: SoundRef | undefined): void {
  if (sound?.kind === 'file') {
    const name = normalizeSoundFileName(sound.fileName);
    if (name) {
      keep.add(name);
    }
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

export type SoundFileConfigSnapshot = {
  giftChimeSound?: SoundRef;
  giftChimeByGiftId?: Record<string, SoundRef>;
  giftChimeDiamondBands?: GiftChimeDiamondBand[];
  commentSound?: SoundRef;
  eventSound?: EventSoundMap;
  configProfiles?: unknown;
  cachedTestGifts?: Array<{ id?: string | number; name?: string }>;
};

export type MissingReferencedSound = {
  fileName: string;
  places: string[];
};

function soundSnapshotFromUnknown(raw: unknown): SoundFileConfigSnapshot | null {
  const rec = asRecord(raw);
  if (!rec) {
    return null;
  }
  return {
    giftChimeSound: rec.giftChimeSound as SoundRef | undefined,
    giftChimeByGiftId: asRecord(rec.giftChimeByGiftId) as Record<string, SoundRef> | undefined,
    giftChimeDiamondBands: Array.isArray(rec.giftChimeDiamondBands)
      ? (rec.giftChimeDiamondBands as GiftChimeDiamondBand[])
      : undefined,
    commentSound: rec.commentSound as SoundRef | undefined,
    eventSound: asRecord(rec.eventSound) as EventSoundMap | undefined,
  };
}

/** 1件の設定で参照中の効果音ファイル名。 */
export function collectReferencedSoundFiles(config: SoundFileConfigSnapshot): Set<string> {
  const keep = new Set<string>();
  addSoundRef(keep, config.giftChimeSound);
  addSoundRef(keep, config.commentSound);
  if (config.giftChimeByGiftId) {
    for (const sound of Object.values(config.giftChimeByGiftId)) {
      addSoundRef(keep, sound);
    }
  }
  if (Array.isArray(config.giftChimeDiamondBands)) {
    for (const band of config.giftChimeDiamondBands) {
      addSoundRef(keep, band?.sound);
    }
  }
  if (config.eventSound) {
    for (const sound of Object.values(config.eventSound)) {
      addSoundRef(keep, sound);
    }
  }
  return keep;
}

/** 今の設定と保存済みプロファイルから参照中の効果音ファイル名。 */
export function collectReferencedSoundFilesFromApp(config: SoundFileConfigSnapshot): Set<string> {
  const keep = collectReferencedSoundFiles(config);
  if (!Array.isArray(config.configProfiles)) {
    return keep;
  }
  for (const item of config.configProfiles) {
    const rec = asRecord(item);
    const inner = rec ? soundSnapshotFromUnknown(rec.config) : null;
    if (!inner) {
      continue;
    }
    for (const name of collectReferencedSoundFiles(inner)) {
      keep.add(name);
    }
  }
  return keep;
}

function addSoundPlace(
  placesByFile: Map<string, string[]>,
  sound: SoundRef | undefined,
  place: string,
): void {
  if (sound?.kind !== 'file') {
    return;
  }
  const name = normalizeSoundFileName(sound.fileName);
  if (!name) {
    return;
  }
  const places = placesByFile.get(name) ?? [];
  if (!places.includes(place)) {
    places.push(place);
  }
  placesByFile.set(name, places);
}

function formatDiamondBandPlace(minDiamonds: number, maxDiamonds: number | null): string {
  if (maxDiamonds == null) {
    return `ギフトタブのダイヤ帯（${minDiamonds}以上）`;
  }
  if (minDiamonds === maxDiamonds) {
    return `ギフトタブのダイヤ帯（${minDiamonds}）`;
  }
  return `ギフトタブのダイヤ帯（${minDiamonds}〜${maxDiamonds}）`;
}

function giftNameById(
  gifts: SoundFileConfigSnapshot['cachedTestGifts'],
): Map<string, string> {
  const map = new Map<string, string>();
  if (!Array.isArray(gifts)) {
    return map;
  }
  for (const gift of gifts) {
    const id = String(gift?.id ?? '').trim();
    const name = String(gift?.name ?? '').trim();
    if (!id || !name) {
      continue;
    }
    map.set(id, name);
  }
  return map;
}

function collectReferencedSoundPlaces(
  config: SoundFileConfigSnapshot,
): Map<string, string[]> {
  const placesByFile = new Map<string, string[]>();
  addSoundPlace(placesByFile, config.commentSound, 'コメントタブのコメント音');
  addSoundPlace(placesByFile, config.giftChimeSound, 'ギフトタブの共通の音');
  if (Array.isArray(config.giftChimeDiamondBands)) {
    for (const band of config.giftChimeDiamondBands) {
      if (!band) {
        continue;
      }
      addSoundPlace(
        placesByFile,
        band.sound,
        formatDiamondBandPlace(band.minDiamonds, band.maxDiamonds ?? null),
      );
    }
  }
  const names = giftNameById(config.cachedTestGifts);
  if (config.giftChimeByGiftId) {
    for (const [giftIdRaw, sound] of Object.entries(config.giftChimeByGiftId)) {
      const giftId = String(giftIdRaw || '').trim();
      if (!giftId) {
        continue;
      }
      const giftName = names.get(giftId);
      const place = giftName
        ? `ギフトタブの「${giftName}」`
        : `ギフトタブの個別音（ID ${giftId}）`;
      addSoundPlace(placesByFile, sound, place);
    }
  }
  if (config.eventSound) {
    for (const type of EVENT_SOUND_TYPES) {
      const label = EVENT_SOUND_PLACE_LABEL[type];
      addSoundPlace(placesByFile, config.eventSound[type], `イベントタブの${label}`);
    }
  }
  return placesByFile;
}

/** 今の設定が指しているファイル効果音と、その場所ラベル。 */
export function listReferencedSoundPlaces(
  config: SoundFileConfigSnapshot,
): MissingReferencedSound[] {
  return [...collectReferencedSoundPlaces(config).entries()]
    .map(([fileName, places]) => ({ fileName, places }))
    .sort((a, b) => a.fileName.localeCompare(b.fileName, 'ja'));
}

/** 今の設定が指しているのに、ディスクに無い効果音（場所つき）。 */
export function listMissingReferencedSounds(
  config: SoundFileConfigSnapshot,
): MissingReferencedSound[] {
  return listReferencedSoundPlaces(config).filter((item) => {
    const full = soundFilePath(item.fileName);
    return !full || !fs.existsSync(full);
  });
}

/** 今の設定が指しているのに、ディスクに無い効果音。 */
export function listMissingReferencedSoundFiles(config: SoundFileConfigSnapshot): string[] {
  return listMissingReferencedSounds(config).map((item) => item.fileName);
}

/** 欠損効果音の一覧（ダイアログ detail 用）。 */
export function formatMissingReferencedSoundsDetail(
  missing: MissingReferencedSound[],
): string {
  if (missing.length === 0) {
    return '';
  }
  const shown = missing.slice(0, MAX_MISSING_SOUND_DETAILS);
  const lines = shown.map((item) => {
    const place = item.places.join('・');
    return `・${place}「${item.fileName}」`;
  });
  if (missing.length > MAX_MISSING_SOUND_DETAILS) {
    lines.push(`・ほか${missing.length - MAX_MISSING_SOUND_DETAILS}件`);
  }
  return lines.join('\n');
}

/** 欠損効果音の案内（トースト／ダイアログ本文の補足用）。 */
export function formatMissingReferencedSoundsMessage(
  missing: MissingReferencedSound[],
): string {
  const intro =
    '効果音がアプリ内フォルダにありません。設定はファイル名だけ保存していて、選んだときの場所は覚えていません。テンプレ音で代用します。もう一度選んでください。';
  if (missing.length === 0) {
    return intro;
  }
  return `${intro}\n${formatMissingReferencedSoundsDetail(missing)}`;
}

/** 今の設定と保存済みプロファイルのどこからも参照されていない効果音を消す。 */
export function pruneUnreferencedSoundFiles(config: SoundFileConfigSnapshot): string[] {
  const keep = collectReferencedSoundFilesFromApp(config);
  const removed: string[] = [];
  for (const name of listSoundFiles()) {
    if (keep.has(name)) {
      continue;
    }
    if (deleteSoundFile(name)) {
      removed.push(name);
    }
  }
  return removed;
}

/** 元のファイル名をそのまま使う（同名は上書き）。不正名のときだけタイムスタンプ名。 */
export function allocateSoundFileName(preferredName: string, fallbackExt: string): string {
  return (
    normalizeSoundFileName(preferredName) ||
    normalizeSoundFileName(`${Date.now().toString(36)}.${fallbackExt}`) ||
    `${Date.now().toString(36)}.${fallbackExt}`
  );
}

export function saveSoundFile(sourcePath: string, preferredName?: string): string {
  const ext = path.extname(sourcePath).toLowerCase().replace(/^\./, '');
  if (!(SOUND_FILE_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new Error('対応していない音声形式です');
  }
  const dir = getSoundsDir();
  const preferred =
    normalizeSoundFileName(preferredName) ||
    normalizeSoundFileName(path.basename(sourcePath)) ||
    `${Date.now().toString(36)}.${ext}`;
  const base = allocateSoundFileName(preferred, ext);
  const dest = path.join(dir, base);
  fs.copyFileSync(sourcePath, dest);
  return base;
}

export function deleteSoundFile(fileName: string): boolean {
  const full = soundFilePath(fileName);
  if (!full || !fs.existsSync(full)) {
    return false;
  }
  fs.unlinkSync(full);
  return true;
}
