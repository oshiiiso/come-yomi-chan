import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { getErrorMessage } from '../shared/error-utils';
import { getLogger } from '../shared/logging-config';
import {
  isAllowedCompanionExecutable,
  isCompanionProcessRunning,
  processNamesForExePath,
  type CompanionAppEntry,
} from '../shared/companion-apps';

const logger = getLogger('companion-launcher');

export type CompanionLaunchStatus =
  | 'already-running'
  | 'launched'
  | 'missing'
  | 'invalid'
  | 'failed';

export interface CompanionLaunchResult {
  status: CompanionLaunchStatus;
  exePath: string;
  id: string;
  name: string;
}

export type CompanionSpawnOptions = {
  runAsAdmin?: boolean;
};

/** PowerShell の単一引用符リテラル（' は ''）。 */
export function powershellSingleQuotedLiteral(value: string): string {
  return `'${String(value).replace(/'/g, "''")}'`;
}

export async function listRunningProcessImageNames(
  options?: {
    exec?: (
      file: string,
      args: string[],
    ) => Promise<{ stdout: string; stderr: string }>;
    platform?: NodeJS.Platform;
  },
): Promise<string[]> {
  const platform = options?.platform ?? process.platform;
  if (platform !== 'win32') {
    return [];
  }

  const run =
    options?.exec ??
    ((file, args) =>
      new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
        execFile(
          file,
          args,
          { windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
          (error, stdout, stderr) => {
            if (error) {
              reject(error);
              return;
            }
            resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
          },
        );
      }));

  try {
    const { stdout } = await run('tasklist', ['/FO', 'CSV', '/NH']);
    return parseTasklistCsv(stdout);
  } catch (error) {
    logger.debug(`起動中プロセスの取得に失敗しました: ${getErrorMessage(error)}`);
    return [];
  }
}

export function parseTasklistCsv(stdout: string): string[] {
  const names: string[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('"')) {
      continue;
    }
    const end = trimmed.indexOf('"', 1);
    if (end <= 1) {
      continue;
    }
    names.push(trimmed.slice(1, end));
  }
  return names;
}

/** 管理者起動用。Hidden の Start-Process -Verb RunAs は UAC が出ず失敗しやすい。 */
export function buildCompanionElevateCommand(exePath: string): string {
  const cwd = path.dirname(exePath);
  return [
    '$shell = New-Object -ComObject Shell.Application',
    // File, Args, Directory, Verb, ShowCmd(1=通常)
    `$shell.ShellExecute(${powershellSingleQuotedLiteral(exePath)}, '', ${powershellSingleQuotedLiteral(cwd)}, 'runas', 1)`,
  ].join('; ');
}

async function spawnCompanionElevated(exePath: string): Promise<void> {
  const command = buildCompanionElevateCommand(exePath);
  await new Promise<void>((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command],
      { windowsHide: true, windowsVerbatimArguments: false },
      (error, _stdout, stderr) => {
        if (error) {
          const detail = String(stderr || '').trim();
          reject(detail ? new Error(detail) : error);
          return;
        }
        resolve();
      },
    );
  });
}

export async function spawnCompanionProcess(
  exePath: string,
  options?: CompanionSpawnOptions,
): Promise<void> {
  if (options?.runAsAdmin && process.platform === 'win32') {
    await spawnCompanionElevated(exePath);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn(exePath, [], {
      cwd: path.dirname(exePath),
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

export async function ensureCompanionRunning(options: {
  entry: CompanionAppEntry;
  listRunning?: () => Promise<string[]>;
  spawnProcess?: (exePath: string, spawnOptions?: CompanionSpawnOptions) => Promise<void>;
  exists?: (filePath: string) => boolean;
}): Promise<CompanionLaunchResult> {
  const entry = options.entry;
  const listRunning = options.listRunning ?? listRunningProcessImageNames;
  const spawnProcess = options.spawnProcess ?? spawnCompanionProcess;
  const exists = options.exists ?? pathExists;
  const label = entry.name.trim() || 'アプリ';
  const configured = entry.exePath.trim();

  const processNames = processNamesForExePath(configured);
  if (processNames.length > 0) {
    const running = await listRunning();
    if (isCompanionProcessRunning(running, processNames)) {
      return {
        id: entry.id,
        name: label,
        status: 'already-running',
        exePath: configured,
      };
    }
  }

  if (!configured) {
    return { id: entry.id, name: label, status: 'missing', exePath: '' };
  }
  if (!isAllowedCompanionExecutable(configured)) {
    return { id: entry.id, name: label, status: 'invalid', exePath: '' };
  }
  if (!exists(configured)) {
    return { id: entry.id, name: label, status: 'missing', exePath: configured };
  }

  try {
    await spawnProcess(configured, { runAsAdmin: entry.runAsAdmin === true });
  } catch (error) {
    logger.warning(`${label}の起動に失敗しました: ${getErrorMessage(error)}`);
    return { id: entry.id, name: label, status: 'failed', exePath: configured };
  }

  return { id: entry.id, name: label, status: 'launched', exePath: configured };
}

function pathExists(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch (error) {
    logger.debug(`実行ファイルを確認できません: ${getErrorMessage(error)}`);
    return false;
  }
}
