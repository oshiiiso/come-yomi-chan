import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ensureCompanionRunning,
  parseTasklistCsv,
} from '../../app/companion-launcher';

test('tasklist CSV からイメージ名を取る', () => {
  const names = parseTasklistCsv(
    [
      '"obs64.exe","1234","Console","1","100 K"',
      '"TikTok LIVE Studio.exe","5678","Console","1","200 K"',
      'bad-line',
      '',
    ].join('\r\n'),
  );
  assert.deepEqual(names, ['obs64.exe', 'TikTok LIVE Studio.exe']);
});

test('すでに起動中なら起動しない', async () => {
  let spawned = false;
  const result = await ensureCompanionRunning({
    entry: {
      id: 'c1',
      name: 'OBS',
      exePath: 'C:\\Apps\\obs64.exe',
      launchOnStart: true,
    },
    listRunning: async () => ['obs64.exe'],
    spawnProcess: async () => {
      spawned = true;
    },
    exists: () => true,
  });
  assert.equal(result.status, 'already-running');
  assert.equal(spawned, false);
});

test('パスが無いときは起動しない', async () => {
  const result = await ensureCompanionRunning({
    entry: {
      id: 'c2',
      name: 'VTube Studio',
      exePath: '',
      launchOnStart: true,
    },
    listRunning: async () => [],
    spawnProcess: async () => {
      throw new Error('should not spawn');
    },
  });
  assert.equal(result.status, 'missing');
});

test('不正な実行ファイルパスは起動しない', async () => {
  const result = await ensureCompanionRunning({
    entry: {
      id: 'c3',
      name: 'VTube Studio',
      exePath: 'VTube Studio.bat',
      launchOnStart: false,
    },
    listRunning: async () => [],
    spawnProcess: async () => {
      throw new Error('should not spawn');
    },
  });
  assert.equal(result.status, 'invalid');
});

test('未起動なら実行ファイルを起動する', async () => {
  const exe = 'C:\\Steam\\steamapps\\common\\VTube Studio\\VTube Studio.exe';
  let spawned = '';
  const result = await ensureCompanionRunning({
    entry: {
      id: 'c4',
      name: 'VTube Studio',
      exePath: exe,
      launchOnStart: true,
    },
    listRunning: async () => [],
    exists: (filePath) => filePath === exe,
    spawnProcess: async (filePath) => {
      spawned = filePath;
    },
  });
  assert.equal(result.status, 'launched');
  assert.equal(spawned, exe);
});
