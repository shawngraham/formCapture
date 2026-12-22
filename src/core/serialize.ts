import type { ExportSummary, FieldResult, FieldStatus, PageRecord, TemplateManifest } from '../types';

export interface ExportMeta {
  notePath: string;
  exportedAt: string; // ISO 8601
  pagesInNote: number;
  cancelled: boolean;
}

/** One CSV cell, quoted per RFC 4180 when it contains a comma, quote, CR or LF. */
export function csvCell(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) {
    return '';
  }
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV: one row per page record. Columns: page, then each field's `<exportKey>` in template order.
 * Raw recognizer text and statuses are written separately to the export quality report.
 */
export function toCsv(
  manifest: TemplateManifest,
  records: PageRecord[],
  opts: { bom?: boolean } = {},
): string {
  const header: string[] = ['page', ...manifest.fields.map(f => f.exportKey)];
  const lines = [header.map(csvCell).join(',')];
  for (const rec of records) {
    const row: Array<string | number | boolean | null> = [rec.page + 1]; // 1-based, as the user sees pages
    for (const f of manifest.fields) {
      row.push(rec.fields[f.exportKey]?.value ?? null);
    }
    lines.push(row.map(csvCell).join(','));
  }
  // CRLF is what RFC 4180 and Excel expect.
  return (opts.bom ? '\uFEFF' : '') + lines.join('\r\n') + '\r\n';
}

/** Clean JSON data document with provenance, template identity, and one key:value record per matched page. */
export function toJson(manifest: TemplateManifest, records: PageRecord[], meta: ExportMeta): string {
  const doc = {
    schema: 'formcapture-export/1',
    template: {
      id: manifest.templateId,
      name: manifest.name,
      fields: manifest.fields.map(f => ({ key: f.exportKey, label: f.label, type: f.type })),
    },
    source: {
      file: meta.notePath,
      exportedAt: meta.exportedAt,
      pagesInNote: meta.pagesInNote,
      recordCount: records.length,
      complete: !meta.cancelled,
    },
    records: records.map(rec => ({
      page: rec.page + 1, // 1-based, matching the CSV and what the user sees on the device
      fields: Object.fromEntries(
        manifest.fields.map(f => [f.exportKey, rec.fields[f.exportKey]?.value ?? null]),
      ),
    })),
  };
  return JSON.stringify(doc, null, 2) + '\n';
}

const missingResult = (type: FieldResult['type']): FieldResult => ({
  value: null,
  raw: '',
  type,
  status: 'cancelled',
});

/** Separate audit/quality document holding raw OCR strings, field statuses, element counts, and warnings. */
export function toQualityReportJson(
  manifest: TemplateManifest,
  records: PageRecord[],
  meta: ExportMeta,
  summary: ExportSummary,
): string {
  const statusCounts: Record<FieldStatus, number> = {
    ok: 0,
    empty: 0,
    ink_but_empty_result: 0,
    unparsed: 0,
    error: 0,
    cancelled: 0,
  };

  const pages = records.map(rec => {
    const fields: Record<string, unknown> = {};
    for (const f of manifest.fields) {
      const r = rec.fields[f.exportKey] ?? missingResult(f.type);
      statusCounts[r.status] += 1;
      fields[f.exportKey] = {
        label: f.label,
        type: r.type,
        required: f.required,
        value: r.value,
        raw: r.raw,
        status: r.status,
        ...(r.elements !== undefined ? { elements: r.elements } : {}),
        ...(r.message !== undefined ? { message: r.message } : {}),
      };
    }
    return {
      page: rec.page + 1,
      pageSize: rec.pageSize,
      fields,
    };
  });

  const report = {
    schema: 'formcapture-quality-report/1',
    template: {
      id: manifest.templateId,
      name: manifest.name,
    },
    source: {
      file: meta.notePath,
      exportedAt: meta.exportedAt,
      pagesInNote: summary.pagesInNote,
      pagesMatched: summary.pagesMatched,
      recordCount: summary.records,
      complete: !summary.cancelled,
    },
    summary: {
      needsReview: summary.needsReview,
      statusCounts,
      warnings: summary.warnings,
    },
    pages,
  };

  return JSON.stringify(report, null, 2) + '\n';
}

const two = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** Local-time stamp for file names: 20261121-140211. */
export function fileStamp(d: Date): string {
  return (
    `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-` +
    `${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`
  );
}

/** Note file name without directory or .note extension, safe to use in a file name. */
export function noteBaseName(notePath: string): string {
  const leaf = notePath.split('/').pop() ?? 'note';
  const base = leaf.replace(/\.note$/i, '').replace(/[^A-Za-z0-9._ -]+/g, '_').trim();
  return base === '' ? 'note' : base;
}

export function exportFileNames(
  notePath: string,
  now: Date,
): { json: string; csv: string; qualityReport: string } {
  const stem = `${noteBaseName(notePath)}_${fileStamp(now)}`;
  return {
    json: `${stem}.json`,
    csv: `${stem}.csv`,
    qualityReport: `${stem}_export_quality_report.json`,
  };
}