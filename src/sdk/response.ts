import { SdkError } from '../export/exportEngine';

/**
 * Every sn-plugin-lib call resolves to a plain `{ success, result, error }` object (the typings say
 * `Object | null | undefined`). Unwrap it, or throw an SdkError carrying the SDK's code and message.
 */
export function unwrap<T>(op: string, res: unknown): T {
  const r = res as { success?: boolean; result?: T | null; error?: { code?: number; message?: string } | null } | null | undefined;
  if (!r || r.success !== true) {
    throw new SdkError(op, r?.error?.message ?? 'no response from the device', r?.error?.code ?? null);
  }
  return r.result as T;
}

/** Like unwrap, for calls whose result is a boolean that must be true. */
export function unwrapOk(op: string, res: unknown): void {
  if (unwrap<boolean | null>(op, res) === false) {
    throw new SdkError(op, 'the device rejected the request');
  }
}

/** recognizeElements is documented as returning one recognized string; accept a few plausible shapes. */
export function extractText(result: unknown): string {
  if (typeof result === 'string') {
    return result;
  }
  if (result && typeof result === 'object') {
    const o = result as Record<string, unknown>;
    for (const k of ['text', 'result', 'content']) {
      if (typeof o[k] === 'string') {
        return o[k] as string;
      }
    }
  }
  return '';
}
