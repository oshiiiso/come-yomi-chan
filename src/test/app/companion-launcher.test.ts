import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCompanionElevateCommand,
  ensureCompanionRunning,
  parseTasklistCsv,
  powershellSingleQuotedLiteral,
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
      runAsAdmin: false,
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
      runAsAdmin: false,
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
      runAsAdmin: false,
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
  let runAsAdmin: boolean | undefined;
  const result = await ensureCompanionRunning({
    entry: {
      id: 'c4',
      name: 'VTube Studio',
      exePath: exe,
      launchOnStart: true,
      runAsAdmin: false,
    },
    listRunning: async () => [],
    exists: (filePath) => filePath === exe,
    spawnProcess: async (filePath, options) => {
      spawned = filePath;
      runAsAdmin = options?.runAsAdmin;
    },
  });
  assert.equal(result.status, 'launched');
  assert.equal(spawned, exe);
  assert.equal(runAsAdmin, false);
});

test('管理者として起動するときは runAsAdmin を渡す', async () => {
  const exe = 'C:\\Apps\\needs-admin.exe';
  let runAsAdmin: boolean | undefined;
  const result = await ensureCompanionRunning({
    entry: {
      id: 'c5',
      name: 'Admin App',
      exePath: exe,
      launchOnStart: false,
      runAsAdmin: true,
    },
    listRunning: async () => [],
    exists: () => true,
    spawnProcess: async (_filePath, options) => {
      runAsAdmin = options?.runAsAdmin;
    },
  });
  assert.equal(result.status, 'launched');
  assert.equal(runAsAdmin, true);
});

test('PowerShell 単一引用符は内側の引用を二重化する', () => {
  assert.equal(powershellSingleQuotedLiteral(`C:\\Apps\\O'Brien\\a.exe`), `'C:\\Apps\\O''Brien\\a.exe'`);
});

test('管理者起動コマンドは空白つきパスを ShellExecute runas にする', () => {
  const exe = 'E:\\TikTok LIVE Studio\\1.41.2\\TikTok LIVE Studio.exe';
  const command = buildCompanionElevateCommand(exe);
  assert.match(command, /Shell\.Application/);
  assert.match(command, /'runas'/);
  assert.match(command, /TikTok LIVE Studio\.exe/);
  assert.match(command, /1\.41\.2/);
});
