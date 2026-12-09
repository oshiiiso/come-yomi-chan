import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COMPANION_APPS_MAX,
  defaultCompanionNameFromExe,
  isAllowedCompanionExecutable,
  isCompanionProcessRunning,
  normalizeCompanionApps,
  processNamesForExePath,
} from '../../shared/companion-apps';

test('実行ファイルは絶対パスのexeだけ通す', () => {
  assert.equal(
    isAllowedCompanionExecutable('C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe'),
    true,
  );
  assert.equal(isAllowedCompanionExecutable('obs64.exe'), false);
  assert.equal(isAllowedCompanionExecutable('C:\\Apps\\obs.bat'), false);
  assert.equal(isAllowedCompanionExecutable(''), false);
});

test('表示名はexe名から拡張子を除く', () => {
  assert.equal(
    defaultCompanionNameFromExe('C:\\Steam\\steamapps\\common\\VTube Studio\\VTube Studio.exe'),
    'VTube Studio',
  );
});

test('OBSの起動中判定は64/32をまとめる', () => {
  assert.deepEqual(processNamesForExePath('C:\\Apps\\obs64.exe'), ['obs64', 'obs32', 'obs']);
  assert.deepEqual(
    processNamesForExePath('C:\\Steam\\VTube Studio\\VTube Studio.exe'),
    ['vtube studio'],
  );
  assert.equal(isCompanionProcessRunning(['obs32.exe'], ['obs64', 'obs32', 'obs']), true);
});

test('一覧は上限10で正規化し、旧3枠から移行する', () => {
  const many = Array.from({ length: 12 }, (_, index) => ({
    id: `c${index}`,
    name: `App${index}`,
    exePath: `C:\\Apps\\app${index}.exe`,
    launchOnStart: false,
    runAsAdmin: index === 0,
  }));
  assert.equal(normalizeCompanionApps(many).length, COMPANION_APPS_MAX);
  assert.equal(normalizeCompanionApps(many)[0]?.runAsAdmin, true);
  assert.equal(normalizeCompanionApps(many)[1]?.runAsAdmin, false);

  const migrated = normalizeCompanionApps(undefined, {
    obsExePath: 'C:\\Apps\\obs64.exe',
    obsLaunchOnStart: true,
    liveStudioExePath: '',
    liveStudioLaunchOnStart: false,
    vtubeStudioExePath: 'D:\\Steam\\steamapps\\common\\VTube Studio\\VTube Studio.exe',
    vtubeStudioLaunchOnStart: false,
  });
  assert.equal(migrated.length, 2);
  assert.equal(migrated[0]?.name, 'OBS');
  assert.equal(migrated[0]?.launchOnStart, true);
  assert.equal(migrated[0]?.runAsAdmin, false);
  assert.equal(migrated[1]?.name, 'VTube Studio');
  assert.equal(
    migrated[1]?.exePath,
    'D:\\Steam\\steamapps\\common\\VTube Studio\\VTube Studio.exe',
  );
});

test('runAsAdmin は true のときだけ残す', () => {
  const [kept] = normalizeCompanionApps([
    {
      id: 'c1',
      name: 'Admin',
      exePath: 'C:\\Apps\\a.exe',
      launchOnStart: false,
      runAsAdmin: true,
    },
  ]);
  assert.equal(kept?.runAsAdmin, true);
  const [off] = normalizeCompanionApps([
    {
      id: 'c2',
      name: 'Normal',
      exePath: 'C:\\Apps\\b.exe',
      runAsAdmin: 'yes',
    },
  ]);
  assert.equal(off?.runAsAdmin, false);
});

test('空の一覧は旧枠へフォールバックしない', () => {
  assert.deepEqual(
    normalizeCompanionApps([], {
      obsExePath: 'C:\\Apps\\obs64.exe',
      obsLaunchOnStart: true,
    }),
    [],
  );
});
