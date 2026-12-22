import type { FieldStatus, FieldType } from '../types';

export interface Coerced {
  value: string | number | null;
  status: FieldStatus;
  message?: string;
}

/**
 * Day-first is the convention on UK/European/Australasian recording sheets.
 * Set to false for month-first (US) sheets. A single constant on purpose: a date such as 03/04/25
 * is ambiguous and the raw text is always exported alongside the parsed value.
 */
export const DAY_FIRST = true;

/** Two-digit years up to this value are read as 20xx, the rest as 19xx. */
const YEAR_PIVOT = 69;

const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** Handwriting recognizers commonly read digits as letters; only applied when the result is then numeric. */
const DIGIT_LOOKALIKES: Record<string, string> = {
  O: '0',
  o: '0',
  D: '0',
  I: '1',
  l: '1',
  '|': '1',
  S: '5',
  s: '5',
  B: '8',
  Z: '2',
  z: '2',
};

function fixDigits(s: string): string {
  return s.replace(/[OoDIl|SsBZz]/g, c => DIGIT_LOOKALIKES[c] ?? c);
}

export function parseNumber(raw: string): number | null {
  const compact = raw.replace(/\s+/g, '').replace(/,/g, '.');
  if (compact === '') {
    return null;
  }
  const plain = /^-?\d+(\.\d+)?$/;
  if (plain.test(compact)) {
    return Number(compact);
  }
  const repaired = fixDigits(compact);
  return plain.test(repaired) ? Number(repaired) : null;
}

export function parseDate(raw: string, dayFirst: boolean = DAY_FIRST): string | null {
  const s = fixDigits(raw.trim()).replace(/\s+/g, '');
  const m = /^(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})$/.exec(s);
  if (!m) {
    return null;
  }
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let year: number;
  let month: number;
  let day: number;
  if (m[1].length === 4) {
    // YYYY-MM-DD (already year-first, so no day/month ambiguity)
    year = a;
    month = b;
    day = c;
  } else {
    year = m[3].length <= 2 ? (c <= YEAR_PIVOT ? 2000 + c : 1900 + c) : c;
    day = dayFirst ? a : b;
    month = dayFirst ? b : a;
  }
  if (year < 1000 || year > 2999) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  const real =
    dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
  return real ? `${year}-${pad(month)}-${pad(day)}` : null;
}

/** Turn the recognizer's raw text into a typed value. Checkboxes are handled by the export engine. */
export function coerce(type: FieldType, rawText: string): Coerced {
  const raw = rawText ?? '';
  switch (type) {
    case 'number': {
      const n = parseNumber(raw);
      return n === null
        ? { value: null, status: 'unparsed', message: 'Not a number' }
        : { value: n, status: 'ok' };
    }
    case 'date': {
      const d = parseDate(raw);
      return d === null
        ? { value: null, status: 'unparsed', message: 'Not a recognised date' }
        : { value: d, status: 'ok' };
    }
    case 'multiline': {
      const v = raw
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map(line => line.trimEnd())
        .join('\n')
        .trim();
      return { value: v === '' ? null : v, status: 'ok' };
    }
    case 'checkbox':
      // Not reached in normal operation; see exportEngine.readField.
      return { value: raw.trim() === '' ? null : raw.trim(), status: 'ok' };
    case 'text':
    default: {
      const v = raw.replace(/\s*\n\s*/g, ' ').trim();
      return { value: v === '' ? null : v, status: 'ok' };
    }
  }
}
