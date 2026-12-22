import { denormalizeRect } from '../core/geometry';
import { coerce } from '../core/coerce';
import { pageMatchesManifest } from '../core/manifest';
import type {
  ExportSummary,
  FieldDef,
  FieldResult,
  PageRecord,
  PageSize,
  Rect,
  TemplateInfo,
  TemplateManifest,
} from '../types';

/** Element type constants, from sn-plugin-lib's ElementType. */
export const TYPE_STROKE = 0;
export const TYPE_TEXT = 500;

/** The parts of an SDK Element this engine reads. */
export interface LassoElement {
  uuid: string;
  type: number;
  textBox?: { textContentFull?: string | null } | null;
}

/** A call into the SDK failed. `code` is the SDK's error code when it gave one. */
export class SdkError extends Error {
  code: number | null;
  constructor(op: string, message: string, code: number | null = null) {
    super(`${op}: ${message}${code !== null ? ` (code ${code})` : ''}`);
    this.code = code;
    this.name = 'SdkError';
  }
}

/**
 * Error codes from getLassoElements that mean "nothing is selected" rather than a real failure.
 * UNKNOWN until observed on a device: the documentation says getLassoElements fails without a
 * lasso but does not give the code. Until a code is listed here, an empty-selection failure is
 * reported as an `error` on that field, which is noisy but never silently loses data.
 * Fill this in after running "Preview this page" over a blank field on a real device.
 */
export const EMPTY_LASSO_CODES = new Set<number>();

/** Everything the engine needs from the device. Real implementation: sdk/liveDeps.ts. */
export interface ExportDeps {
  saveNote(): Promise<void>;
  getCurrentPage(): Promise<number>;
  getPageCount(): Promise<number>;
  getTemplate(page: number): Promise<TemplateInfo | null>;
  getPageSize(page: number): Promise<PageSize>;
  jumpToPage(page: number): Promise<void>;
  /** Resolves true when the device selected something, false when the rectangle held nothing. Rejects on a real failure. */
  lasso(rect: Rect): Promise<boolean>;
  getLassoElements(): Promise<LassoElement[]>;
  recognize(elements: LassoElement[], size: PageSize): Promise<string>;
  recycle(el: LassoElement): Promise<void>;
  clearLasso(): Promise<void>;
  cancelRecognize(): Promise<void>;
}

export interface Progress {
  phase: 'scanning' | 'reading' | 'done';
  /** 1-based index among matched pages. */
  matchedIndex: number;
  matchedTotal: number;
  /** Zero-based page index in the note. */
  page: number;
  fieldIndex: number;
  fieldTotal: number;
  fieldLabel: string;
}

export interface RunOptions {
  shouldCancel?: () => boolean;
  onProgress?: (p: Progress) => void;
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Read one field of the page that is currently open. Never throws; failures become a status. */
export async function readField(f: FieldDef, size: PageSize, deps: ExportDeps): Promise<FieldResult> {
  const base = { type: f.type };
  const rect = denormalizeRect(f.rectNorm, size);

  let selected: boolean;
  try {
    selected = await deps.lasso(rect);
  } catch (e) {
    return { ...base, value: null, raw: '', status: 'error', message: `Select failed: ${msg(e)}` };
  }
  if (!selected) {
    // Observed on a device: lassoElements answers `false` (not an error) when the rectangle holds
    // no ink. A blank field is a valid answer; an unticked box is false.
    return f.type === 'checkbox'
      ? { ...base, value: false, raw: '', status: 'ok', elements: 0 }
      : { ...base, value: null, raw: '', status: 'empty', elements: 0 };
  }

  let all: LassoElement[];
  try {
    all = await deps.getLassoElements();
  } catch (e) {
    if (e instanceof SdkError && e.code !== null && EMPTY_LASSO_CODES.has(e.code)) {
      return { ...base, value: null, raw: '', status: 'empty', elements: 0 };
    }
    return { ...base, value: null, raw: '', status: 'error', message: `Read selection failed: ${msg(e)}` };
  }

  const strokes = all.filter(e => e.type === TYPE_STROKE);
  const texts = all.filter(e => e.type === TYPE_TEXT);
  const count = strokes.length + texts.length;

  try {
    if (count === 0) {
      // An unticked box is a real answer (false), not missing data. Read failures never reach here.
      return f.type === 'checkbox'
        ? { ...base, value: false, raw: '', status: 'ok', elements: 0 }
        : { ...base, value: null, raw: '', status: 'empty', elements: 0 };
    }

    // A tick or cross is ink, not text: any ink in the box means ticked.
    if (f.type === 'checkbox') {
      return { ...base, value: true, raw: '', status: 'ok', elements: count };
    }

    // Typed text boxes already hold their text; only handwriting needs the recognizer.
    const typed = texts.map(t => (t.textBox?.textContentFull ?? '').trim()).filter(s => s !== '');
    let written = '';
    if (strokes.length > 0) {
      let rec = await deps.recognize(strokes, size);
      if (rec.trim() === '') {
        // Empty text for a box that has ink is suspect (the host can drop its element cache
        // between the read and the recognition). Retry once before reporting it.
        rec = await deps.recognize(strokes, size);
      }
      if (rec.trim() === '' && typed.length === 0) {
        return {
          ...base,
          value: null,
          raw: '',
          status: 'ink_but_empty_result',
          elements: count,
          message: 'Ink found but the recognizer returned nothing',
        };
      }
      written = rec;
    }

    const raw = [written, ...typed].filter(s => s.trim() !== '').join('\n');
    const c = coerce(f.type, raw);
    return { ...base, value: c.value, raw, status: c.status, elements: count, message: c.message };
  } catch (e) {
    return { ...base, value: null, raw: '', status: 'error', elements: count, message: msg(e) };
  } finally {
    // Release native cache entries as soon as they are used.
    await Promise.all(all.map(el => deps.recycle(el).catch(() => undefined)));
  }
}

/** Read every field of the page that is currently open. */
export async function readCurrentPage(
  manifest: TemplateManifest,
  page: number,
  size: PageSize,
  deps: ExportDeps,
  opts: RunOptions & { matchedIndex?: number; matchedTotal?: number } = {},
): Promise<PageRecord> {
  const fields: Record<string, FieldResult> = {};
  let cancelled = false;
  for (let i = 0; i < manifest.fields.length; i += 1) {
    const f = manifest.fields[i];
    if (cancelled || opts.shouldCancel?.()) {
      cancelled = true;
      fields[f.exportKey] = { type: f.type, value: null, raw: '', status: 'cancelled' };
      continue;
    }
    opts.onProgress?.({
      phase: 'reading',
      matchedIndex: opts.matchedIndex ?? 1,
      matchedTotal: opts.matchedTotal ?? 1,
      page,
      fieldIndex: i + 1,
      fieldTotal: manifest.fields.length,
      fieldLabel: f.label,
    });
    fields[f.exportKey] = await readField(f, size, deps);
  }
  return { page, pageSize: size, fields };
}

const REVIEW = new Set(['ink_but_empty_result', 'unparsed', 'error', 'cancelled']);

/** Count fields a human should look at, and describe empty required fields. */
export function reviewRecords(manifest: TemplateManifest, records: PageRecord[]): { count: number; warnings: string[] } {
  let count = 0;
  const warnings: string[] = [];
  const reasons = new Map<string, number>();
  for (const rec of records) {
    for (const f of manifest.fields) {
      const r = rec.fields[f.exportKey];
      if (!r) {
        continue;
      }
      if (REVIEW.has(r.status)) {
        count += 1;
        if (r.status !== 'cancelled') {
          const why = `${r.status}: ${r.message ?? '(no detail)'}`;
          reasons.set(why, (reasons.get(why) ?? 0) + 1);
        }
      } else if (f.required && r.status === 'empty') {
        count += 1;
        warnings.push(`Page ${rec.page + 1}: required field "${f.label}" is empty.`);
      }
    }
  }
  // Most common reasons first, so a systematic failure is visible at once instead of 40 identical lines.
  const summary = [...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([why, n]) => `${n}× ${why}`);
  return { count, warnings: [...summary, ...warnings] };
}

/** Walk the whole open note and read every page that uses this template. */
export async function runExport(
  manifest: TemplateManifest,
  deps: ExportDeps,
  opts: RunOptions = {},
): Promise<{ records: PageRecord[]; summary: ExportSummary }> {
  const warnings: string[] = [];
  const records: PageRecord[] = [];
  let startPage = 0;
  /** The page the device is showing, so we only navigate when we have to. */
  let showing = 0;
  let cancelled = false;
  let total = 0;
  const matched: number[] = [];

  try {
    // Flush the open note's in-memory edits so path-based reads see every page.
    try {
      await deps.saveNote();
    } catch (e) {
      warnings.push(`Could not save the note before reading (${msg(e)}); recent pages may be missing.`);
    }

    startPage = await deps.getCurrentPage();
    showing = startPage;
    total = await deps.getPageCount();

    for (let p = 0; p < total; p += 1) {
      opts.onProgress?.({
        phase: 'scanning', matchedIndex: 0, matchedTotal: 0, page: p, fieldIndex: 0, fieldTotal: 0, fieldLabel: '',
      });
      try {
        const tpl = await deps.getTemplate(p);
        if (pageMatchesManifest(tpl, manifest)) {
          matched.push(p);
        }
      } catch (e) {
        warnings.push(`Page ${p + 1}: could not read its template (${msg(e)}); skipped.`);
      }
    }

    for (let i = 0; i < matched.length; i += 1) {
      if (opts.shouldCancel?.()) {
        cancelled = true;
        break;
      }
      const page = matched[i];
      try {
        if (page !== showing) {
          await deps.jumpToPage(page);
          showing = page;
        }
        const size = await deps.getPageSize(page);
        const rec = await readCurrentPage(manifest, page, size, deps, {
          ...opts,
          matchedIndex: i + 1,
          matchedTotal: matched.length,
        });
        records.push(rec);
        if (Object.values(rec.fields).some(r => r.status === 'cancelled')) {
          cancelled = true;
          break;
        }
      } catch (e) {
        warnings.push(`Page ${page + 1}: could not be read (${msg(e)}); skipped.`);
      }
    }
  } finally {
    if (opts.shouldCancel?.()) {
      cancelled = true;
      await deps.cancelRecognize().catch(() => undefined);
    }
    // Leave the page as the user left it: no stray lasso, same page showing.
    await deps.clearLasso().catch(() => undefined);
    if (showing !== startPage) {
      await deps.jumpToPage(startPage).catch(() => undefined);
    }
  }

  const review = reviewRecords(manifest, records);
  opts.onProgress?.({
    phase: 'done', matchedIndex: matched.length, matchedTotal: matched.length, page: startPage,
    fieldIndex: 0, fieldTotal: 0, fieldLabel: '',
  });
  return {
    records,
    summary: {
      pagesInNote: total,
      pagesMatched: matched.length,
      records: records.length,
      cancelled,
      needsReview: review.count,
      warnings: [...warnings, ...review.warnings],
    },
  };
}

/** Dry run on the page currently showing: nothing is written, nothing is navigated. */
export async function previewCurrentPage(
  manifest: TemplateManifest,
  deps: ExportDeps,
  opts: RunOptions = {},
): Promise<{ record: PageRecord | null; message?: string }> {
  try {
    const page = await deps.getCurrentPage();
    const tpl = await deps.getTemplate(page);
    if (!pageMatchesManifest(tpl, manifest)) {
      return { record: null, message: 'This page does not use the template this field map was drawn for.' };
    }
    const size = await deps.getPageSize(page);
    return { record: await readCurrentPage(manifest, page, size, deps, opts) };
  } finally {
    await deps.clearLasso().catch(() => undefined);
  }
}
