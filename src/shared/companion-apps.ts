import path from 'path';

export const COMPANION_APPS_MAX = 10;
export const COMPANION_NAME_MAX = 40;
export const COMPANION_EXE_PATH_MAX = 500;

export interface CompanionAppEntry {
  id: string;
  name: string;
  exePath: string;
  launchOnStart: boolean;
  /** Windows で UAC 付き起動する */
  runAsAdmin: boolean;
}

export function isAllowedCompanionExecutable(filePath: string): boolean {
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    return false;
  }
  if (!path.isAbsolute(trimmed)) {
    return false;
  }
  return path.extname(trimmed).toLowerCase() === '.exe';
}

export function normalizeProcessImageName(name: string): string {
  return name.trim().toLowerCase().replace(/\.exe$/i, '');
}

export function defaultCompanionNameFromExe(exePath: string): string {
  const base = path.basename(exePath.trim());
  if (!base) {
    return '';
  }
  return base.replace(/\.exe$/i, '').slice(0, COMPANION_NAME_MAX);
}

/** 起動中判定用。OBS は 64/32/共通名をまとめて見る */
export function processNamesForExePath(exePath: string): string[] {
  const base = normalizeProcessImageName(path.basename(exePath));
  if (!base) {
    return [];
  }
  if (base === 'obs64' || base === 'obs32' || base === 'obs') {
    return ['obs64', 'obs32', 'obs'];
  }
  return [base];
}

export function isCompanionProcessRunning(
  runningNames: Iterable<string>,
  processNames: readonly string[],
): boolean {
  const running = new Set(
    [...runningNames].map((name) => normalizeProcessImageName(name)).filter(Boolean),
  );
  return processNames.some((name) => running.has(normalizeProcessImageName(name)));
}

export function createCompanionAppId(now = Date.now()): string {
  return `c_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function normalizeOneCompanion(
  value: unknown,
  usedIds: Set<string>,
): CompanionAppEntry | null {
  const record = asRecord(value);
  if (!record) {
    return null;
  }
  const exePath = String(record.exePath ?? '')
    .trim()
    .slice(0, COMPANION_EXE_PATH_MAX);
  if (!exePath && !String(record.name ?? '').trim()) {
    return null;
  }
  let id = String(record.id ?? '')
    .trim()
    .slice(0, 80);
  if (!id || usedIds.has(id)) {
    id = createCompanionAppId();
  }
  usedIds.add(id);
  const rawName = String(record.name ?? '').trim().slice(0, COMPANION_NAME_MAX);
  const name = rawName || defaultCompanionNameFromExe(exePath) || 'アプリ';
  return {
    id,
    name,
    exePath,
    launchOnStart: record.launchOnStart === true,
    runAsAdmin: record.runAsAdmin === true,
  };
}

function legacyCompanionEntries(raw: Record<string, unknown>): CompanionAppEntry[] {
  const specs: Array<{ name: string; pathKey: string; launchKey: string }> = [
    { name: 'OBS', pathKey: 'obsExePath', launchKey: 'obsLaunchOnStart' },
    {
      name: 'TikTok LIVE Studio',
      pathKey: 'liveStudioExePath',
      launchKey: 'liveStudioLaunchOnStart',
    },
    {
      name: 'VTube Studio',
      pathKey: 'vtubeStudioExePath',
      launchKey: 'vtubeStudioLaunchOnStart',
    },
  ];
  const usedIds = new Set<string>();
  const out: CompanionAppEntry[] = [];
  for (const spec of specs) {
    if (out.length >= COMPANION_APPS_MAX) {
      break;
    }
    const exePath = String(raw[spec.pathKey] ?? '')
      .trim()
      .slice(0, COMPANION_EXE_PATH_MAX);
    const launchOnStart = raw[spec.launchKey] === true;
    if (!exePath && !launchOnStart) {
      continue;
    }
    const entry = normalizeOneCompanion(
      {
        id: createCompanionAppId(),
        name: spec.name,
        exePath,
        launchOnStart,
        runAsAdmin: false,
      },
      usedIds,
    );
    if (entry) {
      out.push(entry);
    }
  }
  return out;
}

export function normalizeCompanionApps(
  value: unknown,
  legacySource?: unknown,
): CompanionAppEntry[] {
  if (Array.isArray(value)) {
    const usedIds = new Set<string>();
    const out: CompanionAppEntry[] = [];
    for (const item of value) {
      if (out.length >= COMPANION_APPS_MAX) {
        break;
      }
      const entry = normalizeOneCompanion(item, usedIds);
      if (entry) {
        out.push(entry);
      }
    }
    return out;
  }

  const legacy = asRecord(legacySource);
  if (legacy) {
    return legacyCompanionEntries(legacy);
  }
  return [];
}

export function findCompanionApp(
  apps: readonly CompanionAppEntry[],
  id: string,
): CompanionAppEntry | undefined {
  const trimmed = id.trim();
  if (!trimmed) {
    return undefined;
  }
  return apps.find((app) => app.id === trimmed);
}
