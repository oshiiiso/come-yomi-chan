import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { test } from 'node:test';
import { buildProfileExport, createProfile } from '../../shared/config-profiles';
import { DEFAULT_CONFIG } from '../../shared/config-store';
import {
  classifyProfilePackageEntry,
  collectProfilePackageMedia,
  estimateProfilePackageBytes,
  formatMissingProfilePackageMediaDetail,
  normalizeProfilePackageEntryPath,
  PROFILE_PACKAGE_MAX_BYTES,
  profilePackageExportFileName,
  readProfilePackageFile,
  writeProfilePackageFile,
} from '../../shared/profile-package';

test('ZIPエントリの危険なパスは拒否する', () => {
  assert.equal(normalizeProfilePackageEntryPath('../x.mp3'), null);
  assert.equal(normalizeProfilePackageEntryPath('sounds/../secret.mp3'), null);
  assert.equal(normalizeProfilePackageEntryPath('/abs/a.mp3'), null);
  assert.equal(normalizeProfilePackageEntryPath('sounds/ok.mp3'), 'sounds/ok.mp3');
  assert.deepEqual(classifyProfilePackageEntry('sounds/ok.mp3'), {
    kind: 'sound',
    fileName: 'ok.mp3',
  });
  assert.deepEqual(classifyProfilePackageEntry('alert-media/a.gif'), {
    kind: 'alertMedia',
    fileName: 'a.gif',
  });
  assert.deepEqual(classifyProfilePackageEntry('profile.json'), { kind: 'profile' });
  assert.equal(classifyProfilePackageEntry('other/x.mp3'), null);
});

test('プロファイル参照の音と画像名を集める', () => {
  const media = collectProfilePackageMedia({
    commentSound: { kind: 'file', fileName: 'comment.mp3' },
    giftChimeSound: { kind: 'template', id: 'gift' },
    giftChimeByGiftId: {
      '1': { kind: 'file', fileName: 'rose.wav' },
    },
    eventAlertMedia: {
      ...DEFAULT_CONFIG.eventAlertMedia,
      gift: { kind: 'file', fileName: 'gift.gif' },
    },
  });
  assert.deepEqual(media.sounds, ['comment.mp3', 'rose.wav']);
  assert.deepEqual(media.alertMedia, ['gift.gif']);
});

test('書き出しファイル名は zip', () => {
  const name = profilePackageExportFileName('配信用', new Date('2026-03-04T00:00:00Z'));
  assert.equal(name, 'コメ読みちゃん_配信用_2026-03-04.zip');
});

test('ZIPの書き出しと読み込みで音・画像が戻る', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'come-yomi-profile-'));
  const soundsDir = path.join(root, 'sounds');
  const alertMediaDir = path.join(root, 'alert-media');
  const importSoundsDir = path.join(root, 'import-sounds');
  const importAlertDir = path.join(root, 'import-alert');
  fs.mkdirSync(soundsDir, { recursive: true });
  fs.mkdirSync(alertMediaDir, { recursive: true });
  fs.writeFileSync(path.join(soundsDir, 'a.mp3'), Buffer.from('sound-a'));
  fs.writeFileSync(path.join(soundsDir, 'ジャックポット.mp3'), Buffer.from('sound-jp'));
  fs.writeFileSync(path.join(alertMediaDir, 'b.gif'), Buffer.from('gif-b'));

  const profile = createProfile('試験', {
    ...DEFAULT_CONFIG,
    commentSound: { kind: 'file', fileName: 'a.mp3' },
    giftChimeSound: { kind: 'file', fileName: 'ジャックポット.mp3' },
    eventAlertMedia: {
      ...DEFAULT_CONFIG.eventAlertMedia,
      follow: { kind: 'file', fileName: 'b.gif' },
    },
  });
  const payload = buildProfileExport(profile);
  const zipPath = path.join(root, 'pack.zip');
  const written = await writeProfilePackageFile(zipPath, payload, { soundsDir, alertMediaDir });
  assert.equal(written.ok, true);
  if (written.ok) {
    assert.equal(written.soundCount, 2);
    assert.equal(written.alertMediaCount, 1);
    assert.equal(written.missingSoundCount, 0);
    assert.equal(written.missingAlertMediaCount, 0);
    assert.deepEqual(written.missingSounds, []);
    assert.deepEqual(written.missingAlertMedia, []);
  }
  assert.ok(fs.statSync(zipPath).size > 0);
  assert.ok(estimateProfilePackageBytes(payload, { soundsDir, alertMediaDir }) < PROFILE_PACKAGE_MAX_BYTES);

  const imported = await readProfilePackageFile(
    zipPath,
    { soundsDir: importSoundsDir, alertMediaDir: importAlertDir },
    DEFAULT_CONFIG,
  );
  assert.equal(imported.ok, true);
  if (!imported.ok) {
    return;
  }
  assert.equal(imported.profile.name, '試験');
  assert.deepEqual(imported.installedSounds, ['a.mp3', 'ジャックポット.mp3']);
  assert.deepEqual(imported.installedAlertMedia, ['b.gif']);
  assert.equal(fs.readFileSync(path.join(importSoundsDir, 'a.mp3'), 'utf8'), 'sound-a');
  assert.equal(fs.readFileSync(path.join(importSoundsDir, 'ジャックポット.mp3'), 'utf8'), 'sound-jp');
  assert.equal(fs.readFileSync(path.join(importAlertDir, 'b.gif'), 'utf8'), 'gif-b');

  fs.rmSync(root, { recursive: true, force: true });
});

test('ディスクに無い音・画像は missing に載せ ZIP には入れない', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'come-yomi-profile-miss-'));
  const soundsDir = path.join(root, 'sounds');
  const alertMediaDir = path.join(root, 'alert-media');
  fs.mkdirSync(soundsDir, { recursive: true });
  fs.mkdirSync(alertMediaDir, { recursive: true });
  fs.writeFileSync(path.join(soundsDir, 'have.mp3'), Buffer.from('ok'));

  const profile = createProfile('欠損', {
    ...DEFAULT_CONFIG,
    commentSound: { kind: 'file', fileName: 'have.mp3' },
    giftChimeSound: { kind: 'file', fileName: 'gone.mp3' },
    eventAlertMedia: {
      ...DEFAULT_CONFIG.eventAlertMedia,
      follow: { kind: 'file', fileName: 'gone.gif' },
    },
  });
  const zipPath = path.join(root, 'pack.zip');
  const written = await writeProfilePackageFile(zipPath, buildProfileExport(profile), {
    soundsDir,
    alertMediaDir,
  });
  assert.equal(written.ok, true);
  if (written.ok) {
    assert.equal(written.soundCount, 1);
    assert.equal(written.alertMediaCount, 0);
    assert.deepEqual(written.missingSounds, ['gone.mp3']);
    assert.deepEqual(written.missingAlertMedia, ['gone.gif']);
    assert.equal(
      formatMissingProfilePackageMediaDetail(written.missingSounds, written.missingAlertMedia),
      '・効果音「gone.mp3」\n・アラート画像「gone.gif」',
    );
  }

  fs.rmSync(root, { recursive: true, force: true });
});

test('不正なZIPではメディアを書き込まない', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'come-yomi-bad-profile-'));
  const soundsDir = path.join(root, 'sounds');
  const alertMediaDir = path.join(root, 'alert-media');
  const importSoundsDir = path.join(root, 'import-sounds');
  fs.mkdirSync(soundsDir, { recursive: true });
  fs.mkdirSync(alertMediaDir, { recursive: true });
  fs.writeFileSync(path.join(soundsDir, 'trap.mp3'), Buffer.from('trap'));

  const profile = createProfile('罠', {
    ...DEFAULT_CONFIG,
    commentSound: { kind: 'file', fileName: 'trap.mp3' },
  });
  const zipPath = path.join(root, 'bad.zip');
  const written = await writeProfilePackageFile(zipPath, buildProfileExport(profile), {
    soundsDir,
    alertMediaDir,
  });
  assert.equal(written.ok, true);

  // profile.json を壊した ZIP を手で作り直す代わりに、中身を差し替えた無効JSONだけZIPにする
  const yazl = await import('yazl');
  const brokenPath = path.join(root, 'broken.zip');
  await new Promise<void>((resolve, reject) => {
    const zip = new yazl.ZipFile();
    const out = fs.createWriteStream(brokenPath);
    out.on('error', reject);
    zip.outputStream.on('error', reject);
    zip.outputStream.pipe(out);
    out.on('close', () => resolve());
    zip.addBuffer(Buffer.from('{not-json', 'utf8'), 'profile.json');
    zip.addFile(path.join(soundsDir, 'trap.mp3'), 'sounds/trap.mp3');
    zip.end();
  });

  const imported = await readProfilePackageFile(
    brokenPath,
    { soundsDir: importSoundsDir, alertMediaDir: path.join(root, 'import-alert') },
    DEFAULT_CONFIG,
  );
  assert.equal(imported.ok, false);
  assert.equal(fs.existsSync(path.join(importSoundsDir, 'trap.mp3')), false);

  fs.rmSync(root, { recursive: true, force: true });
});
