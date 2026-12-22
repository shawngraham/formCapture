/**
 * The SDK documents hasPermission / requestPermission as returning a plain number, but a host build
 * could return a numeric string, a boolean or an { success, result } wrapper like most other SDK
 * calls. Anything unrecognised is treated as "not granted", and the raw value is kept for display.
 */
export function toStatus(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (typeof raw === 'boolean') {
    return raw ? 1 : 0;
  }
  if (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))) {
    return Number(raw);
  }
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    for (const k of ['result', 'data', 'value']) {
      if (k in o) {
        return toStatus(o[k]);
      }
    }
  }
  return 0;
}

/** Short printable form of whatever the host returned or threw. */
export function describeRaw(raw: unknown): string {
  if (raw instanceof Error) {
    return `threw ${raw.name}: ${raw.message}`;
  }
  if (raw === undefined) {
    return 'undefined';
  }
  try {
    return `${typeof raw} ${JSON.stringify(raw)}`;
  } catch {
    return String(raw);
  }
}

export const isGranted = (status: number): boolean => status >= 1;
