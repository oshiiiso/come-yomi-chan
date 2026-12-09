import fs from 'fs';
import path from 'path';
import yazl from 'yazl';
import yauzl from 'yauzl';
import {
  collectReferencedAlertMediaFiles,
  getAlertMediaDir,
} from './alert-media-files';
import {
  buildProfileExport,
  profileFromImportPayload,
  type ConfigProfile,
  type ProfileExportPayload,
} from './config-profiles';
import { normalizeAlertMediaFileName } from './event-alert';
import {
  collectReferencedSoundFiles,
  getSoundsDir,
  type SoundFileConfigSnapshot,
} from './sound-files';
import { normalizeSoundFileName } from './sound-ref';
import type { AppConfig } from './types';

/** 音・画像込みプロファイル ZIP の上限（バイト）。 */
export const PROFILE_PACKAGE_MAX_BYTES = 500 * 1024 * 1024;

/** 旧 JSON だけの読み込み上限（バイト）。 */
export const PROFILE_JSON_IMPORT_MAX_BYTES = 1_000_000;

export const PROFILE_PACKAGE_JSON_ENTRY = 'profile.json';
export const PROFILE_PACKAGE_SOUNDS_PREFIX = 'sounds/';
export const PROFILE_PACKAGE_ALERT_MEDIA_PREFIX = 'alert-media/';

export type ProfilePackageMediaDirs = {
  soundsDir: string;
  alertMediaDir: string;
};

export type ProfilePackageMediaNames = {
  sounds: string[];
  alertMedia: string[];
};

export type ProfilePackageExportResult =
  | {
      ok: true;
      soundCount: number;
      alertMediaCount: number;
      missingSoundCount: number;
      missingAlertMediaCount: number;
      missingSounds: string[];
      missingAlertMedia: string[];
    }
  | { ok: false; reason: 'too_large' | 'write_failed'; message?: string };

/** 書き出し時に ZIP へ入れられなかった音・画像の一覧行（トースト用）。 */
const MAX_MISSING_MEDIA_DETAILS = 8;

export function formatMissingProfilePackageMediaDetail(
  missingSounds: string[],
  missingAlertMedia: string[],
): string {
  const items = [
    ...missingSounds.map((fileName) => `・効果音「${fileName}」`),
    ...missingAlertMedia.map((fileName) => `・アラート画像「${fileName}」`),
  ];
  if (items.length === 0) {
    return '';
  }
  const shown = items.slice(0, MAX_MISSING_MEDIA_DETAILS);
  if (items.length > MAX_MISSING_MEDIA_DETAILS) {
    shown.push(`・ほか${items.length - MAX_MISSING_MEDIA_DETAILS}件`);
  }
  return shown.join('\n');
}

export type ProfilePackageImportResult =
  | {
      ok: true;
      profile: ConfigProfile;
      installedSounds: string[];
      installedAlertMedia: string[];
    }
  | {
      ok: false;
      reason: 'too_large' | 'invalid' | 'read_failed';
      message?: string;
    };

function asSoundSnapshot(config: Partial<AppConfig>): SoundFileConfigSnapshot {
  return {
    giftChimeSound: config.giftChimeSound,
    giftChimeByGiftId: config.giftChimeByGiftId,
    giftChimeDiamondBands: config.giftChimeDiamondBands,
    commentSound: config.commentSound,
    eventSound: config.eventSound,
  };
}

/** プロファイル設定が参照する効果音・アラート画像のファイル名。 */
export function collectProfilePackageMedia(
  config: Partial<AppConfig>,
): ProfilePackageMediaNames {
  const sounds = [...collectReferencedSoundFiles(asSoundSnapshot(config))].sort((a, b) =>
    a.localeCompare(b, 'ja'),
  );
  const alertMedia = [...collectReferencedAlertMediaFiles(config.eventAlertMedia)].sort((a, b) =>
    a.localeCompare(b, 'ja'),
  );
  return { sounds, alertMedia };
}

/** ZIP エントリ名を正規化。Zip Slip や絶対パスは拒否。 */
export function normalizeProfilePackageEntryPath(entryFileName: string): string | null {
  const raw = String(entryFileName || '').replace(/\\/g, '/').trim();
  if (!raw || raw.includes('\0')) {
    return null;
  }
  if (path.posix.isAbsolute(raw) || path.win32.isAbsolute(raw)) {
    return null;
  }
  const parts = raw.split('/').filter((part) => part && part !== '.');
  if (parts.length === 0 || parts.some((part) => part === '..')) {
    return null;
  }
  return parts.join('/');
}

export function classifyProfilePackageEntry(
  entryPath: string,
):
  | { kind: 'profile' }
  | { kind: 'sound'; fileName: string }
  | { kind: 'alertMedia'; fileName: string }
  | null {
  const normalized = normalizeProfilePackageEntryPath(entryPath);
  if (!normalized) {
    return null;
  }
  if (normalized === PROFILE_PACKAGE_JSON_ENTRY) {
    return { kind: 'profile' };
  }
  if (normalized.startsWith(PROFILE_PACKAGE_SOUNDS_PREFIX)) {
    const fileName = normalizeSoundFileName(normalized.slice(PROFILE_PACKAGE_SOUNDS_PREFIX.length));
    return fileName ? { kind: 'sound', fileName } : null;
  }
  if (normalized.startsWith(PROFILE_PACKAGE_ALERT_MEDIA_PREFIX)) {
    const fileName = normalizeAlertMediaFileName(
      normalized.slice(PROFILE_PACKAGE_ALERT_MEDIA_PREFIX.length),
    );
    return fileName ? { kind: 'alertMedia', fileName } : null;
  }
  return null;
}

function fileSizeOrZero(fullPath: string): number {
  try {
    const stat = fs.statSync(fullPath);
    return stat.isFile() ? stat.size : 0;
  } catch {
    return 0;
  }
}

/** 書き出し前の概算サイズ（JSON＋存在するメディア）。 */
export function estimateProfilePackageBytes(
  payload: ProfileExportPayload,
  mediaDirs: ProfilePackageMediaDirs,
): number {
  const jsonBytes = Buffer.byteLength(`${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  const media = collectProfilePackageMedia(payload.profile.config);
  let total = jsonBytes;
  for (const name of media.sounds) {
    total += fileSizeOrZero(path.join(mediaDirs.soundsDir, name));
  }
  for (const name of media.alertMedia) {
    total += fileSizeOrZero(path.join(mediaDirs.alertMediaDir, name));
  }
  return total;
}

export function defaultProfilePackageMediaDirs(): ProfilePackageMediaDirs {
  return {
    soundsDir: getSoundsDir(),
    alertMediaDir: getAlertMediaDir(),
  };
}

export function profilePackageExportFileName(name: string, now = new Date()): string {
  const pad = (num: number) => String(num).padStart(2, '0');
  const safe = name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'profile';
  return `コメ読みちゃん_${safe}_${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`;
}

export function isProfilePackageZipPath(filePath: string): boolean {
  return path.extname(filePath).toLowerCase() === '.zip';
}

function openZipFile(sourcePath: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(sourcePath, { lazyEntries: true, autoClose: true }, (error, zip) => {
      if (error || !zip) {
        reject(error || new Error('zip open failed'));
        return;
      }
      resolve(zip);
    });
  });
}

function readEntryBuffer(zipFile: yauzl.ZipFile, entry: yauzl.Entry): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zipFile.openReadStream(entry, (error, stream) => {
      if (error || !stream) {
        reject(error || new Error('entry stream missing'));
        return;
      }
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      stream.on('error', reject);
      stream.on('end', () => {
        resolve(Buffer.concat(chunks));
      });
    });
  });
}

function walkZipEntries(
  zipFile: yauzl.ZipFile,
  onEntry: (entry: yauzl.Entry) => Promise<'continue' | 'stop'>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let stopped = false;
    zipFile.on('error', reject);
    zipFile.on('end', () => {
      if (!stopped) {
        resolve();
      }
    });
    zipFile.readEntry();
    zipFile.on('entry', (entry: yauzl.Entry) => {
      void (async () => {
        try {
          if (stopped) {
            return;
          }
          if (/\/$/.test(entry.fileName)) {
            zipFile.readEntry();
            return;
          }
          const next = await onEntry(entry);
          if (next === 'stop') {
            stopped = true;
            resolve();
            try {
              zipFile.close();
            } catch {
              // ignore
            }
            return;
          }
          zipFile.readEntry();
        } catch (error) {
          reject(error);
        }
      })();
    });
  });
}

async function readProfileJsonFromZip(sourcePath: string): Promise<unknown> {
  const zipFile = await openZipFile(sourcePath);
  let profileRaw: unknown = null;
  await walkZipEntries(zipFile, async (entry) => {
    const classified = classifyProfilePackageEntry(entry.fileName);
    if (!classified || classified.kind !== 'profile') {
      return 'continue';
    }
    if (entry.uncompressedSize > PROFILE_PACKAGE_MAX_BYTES) {
      throw new Error('profile entry too large');
    }
    const buffer = await readEntryBuffer(zipFile, entry);
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    profileRaw = JSON.parse(text);
    return 'stop';
  });
  return profileRaw;
}

export async function writeProfilePackageFile(
  destPath: string,
  payload: ProfileExportPayload,
  mediaDirs: ProfilePackageMediaDirs = defaultProfilePackageMediaDirs(),
): Promise<ProfilePackageExportResult> {
  const estimated = estimateProfilePackageBytes(payload, mediaDirs);
  if (estimated > PROFILE_PACKAGE_MAX_BYTES) {
    return { ok: false, reason: 'too_large' };
  }
  const media = collectProfilePackageMedia(payload.profile.config);
  const existingSounds = media.sounds.filter((name) =>
    fs.existsSync(path.join(mediaDirs.soundsDir, name)),
  );
  const existingAlertMedia = media.alertMedia.filter((name) =>
    fs.existsSync(path.join(mediaDirs.alertMediaDir, name)),
  );
  const missingSounds = media.sounds.filter((name) => !existingSounds.includes(name));
  const missingAlertMedia = media.alertMedia.filter(
    (name) => !existingAlertMedia.includes(name),
  );

  try {
    await new Promise<void>((resolve, reject) => {
      const zip = new yazl.ZipFile();
      const output = fs.createWriteStream(destPath);
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        reject(error);
      };
      output.on('error', fail);
      zip.outputStream.on('error', fail);
      zip.outputStream.pipe(output);
      output.on('close', () => {
        if (settled) {
          return;
        }
        settled = true;
        resolve();
      });

      zip.addBuffer(
        Buffer.from(`${JSON.stringify(payload, null, 2)}\n`, 'utf8'),
        PROFILE_PACKAGE_JSON_ENTRY,
      );
      for (const name of existingSounds) {
        zip.addFile(path.join(mediaDirs.soundsDir, name), `${PROFILE_PACKAGE_SOUNDS_PREFIX}${name}`);
      }
      for (const name of existingAlertMedia) {
        zip.addFile(
          path.join(mediaDirs.alertMediaDir, name),
          `${PROFILE_PACKAGE_ALERT_MEDIA_PREFIX}${name}`,
        );
      }
      zip.end();
    });
  } catch (error) {
    try {
      if (fs.existsSync(destPath)) {
        fs.unlinkSync(destPath);
      }
    } catch {
      // ignore cleanup errors
    }
    return {
      ok: false,
      reason: 'write_failed',
      message: error instanceof Error ? error.message : String(error),
    };
  }

  const written = fileSizeOrZero(destPath);
  if (written <= 0 || written > PROFILE_PACKAGE_MAX_BYTES) {
    try {
      fs.unlinkSync(destPath);
    } catch {
      // ignore
    }
    return { ok: false, reason: 'too_large' };
  }

  return {
    ok: true,
    soundCount: existingSounds.length,
    alertMediaCount: existingAlertMedia.length,
    missingSoundCount: missingSounds.length,
    missingAlertMediaCount: missingAlertMedia.length,
    missingSounds,
    missingAlertMedia,
  };
}

export async function readProfilePackageFile(
  sourcePath: string,
  mediaDirs: ProfilePackageMediaDirs = defaultProfilePackageMediaDirs(),
  current: AppConfig,
): Promise<ProfilePackageImportResult> {
  const size = fileSizeOrZero(sourcePath);
  if (size <= 0) {
    return { ok: false, reason: 'invalid' };
  }
  if (size > PROFILE_PACKAGE_MAX_BYTES) {
    return { ok: false, reason: 'too_large' };
  }

  try {
    let profileRaw: unknown;
    try {
      profileRaw = await readProfileJsonFromZip(sourcePath);
    } catch (error) {
      if (error instanceof SyntaxError) {
        return { ok: false, reason: 'invalid' };
      }
      throw error;
    }
    const profile = profileFromImportPayload(profileRaw, current);
    if (!profile) {
      return { ok: false, reason: 'invalid' };
    }

    fs.mkdirSync(mediaDirs.soundsDir, { recursive: true });
    fs.mkdirSync(mediaDirs.alertMediaDir, { recursive: true });

    const zipFile = await openZipFile(sourcePath);
    const installedSounds: string[] = [];
    const installedAlertMedia: string[] = [];
    let writtenBytes = 0;

    await walkZipEntries(zipFile, async (entry) => {
      const classified = classifyProfilePackageEntry(entry.fileName);
      if (!classified || classified.kind === 'profile') {
        return 'continue';
      }
      if (entry.uncompressedSize > PROFILE_PACKAGE_MAX_BYTES) {
        throw new Error('entry too large');
      }
      if (writtenBytes + entry.uncompressedSize > PROFILE_PACKAGE_MAX_BYTES) {
        throw new Error('extracted media too large');
      }
      const buffer = await readEntryBuffer(zipFile, entry);
      writtenBytes += buffer.length;
      if (writtenBytes > PROFILE_PACKAGE_MAX_BYTES) {
        throw new Error('extracted media too large');
      }
      if (classified.kind === 'sound') {
        fs.writeFileSync(path.join(mediaDirs.soundsDir, classified.fileName), buffer);
        installedSounds.push(classified.fileName);
      } else {
        fs.writeFileSync(path.join(mediaDirs.alertMediaDir, classified.fileName), buffer);
        installedAlertMedia.push(classified.fileName);
      }
      return 'continue';
    });

    return {
      ok: true,
      profile,
      installedSounds: [...new Set(installedSounds)].sort((a, b) => a.localeCompare(b, 'ja')),
      installedAlertMedia: [...new Set(installedAlertMedia)].sort((a, b) =>
        a.localeCompare(b, 'ja'),
      ),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('too large')) {
      return { ok: false, reason: 'too_large', message };
    }
    return {
      ok: false,
      reason: 'read_failed',
      message,
    };
  }
}

export function buildProfilePackagePayload(profile: ConfigProfile, now = new Date()): ProfileExportPayload {
  return buildProfileExport(profile, now);
}
