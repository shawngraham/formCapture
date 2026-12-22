import { PluginManager } from 'sn-plugin-lib';
import { describeRaw, isGranted, toStatus } from './permissionValue';

export const FILE_READ = 'plugin.permission.FILE:READ';
export const FILE_WRITE = 'plugin.permission.FILE:WRITE';
/** Declared in PluginConfig.json `uses-permissions`; requesting anything undeclared fails with error 1500. */
export const REQUIRED_PERMISSIONS = [FILE_READ, FILE_WRITE] as const;

const short = (p: string): string => p.replace('plugin.permission.', '');

export interface CheckOutcome {
  missing: string[];
  /** One line per call: what the host actually returned. Shown on the permission screen. */
  log: string[];
}

export async function checkPermissions(): Promise<CheckOutcome> {
  const missing: string[] = [];
  const log: string[] = [];
  for (const p of REQUIRED_PERMISSIONS) {
    let status = 0;
    try {
      const raw: unknown = await PluginManager.hasPermission(p);
      status = toStatus(raw);
      log.push(`hasPermission ${short(p)} -> ${describeRaw(raw)}`);
    } catch (e) {
      log.push(`hasPermission ${short(p)} -> ${describeRaw(e)}`);
    }
    if (!isGranted(status)) {
      missing.push(p);
    }
  }
  return { missing, log };
}

export interface RequestOutcome {
  granted: boolean;
  /** True only when every requested permission was granted as "Always allow" (status >= 2). */
  alwaysGranted: boolean;
  denied: string[];
  log: string[];
}

/**
 * Ask for each missing permission. Documented results: 1 (this time only), 2 (always), 0 (denied),
 * -1 (user cancelled). Nothing is swallowed: every raw result or exception goes into `log`.
 */
export async function requestMissing(missing: string[]): Promise<RequestOutcome> {
  const denied: string[] = [];
  const log: string[] = [];
  let alwaysGranted = true;

  for (const p of missing) {
    let status = 0;
    try {
      const raw: unknown = await PluginManager.requestPermission(p, 'FormCapture reads your handwriting and saves exports');
      status = toStatus(raw);
      log.push(`requestPermission ${short(p)} -> ${describeRaw(raw)}`);
    } catch (e) {
      log.push(`requestPermission ${short(p)} -> ${describeRaw(e)}`);
    }
    if (!isGranted(status)) {
      denied.push(p);
      alwaysGranted = false;
    } else if (status < 2) {
      alwaysGranted = false;
    }
  }
  return { granted: denied.length === 0, alwaysGranted, denied, log };
}

export const describePermission = (p: string): string =>
  p === FILE_READ ? 'read your notes' : p === FILE_WRITE ? 'save exports and template backups' : p;