import { exportFileNames, toCsv, toJson, toQualityReportJson } from '../core/serialize';
import type { ExportSummary, PageRecord, TemplateManifest } from '../types';
import { joinPath, type FileIO } from './fileIO';

export const CSV_BOM = true;

export interface WrittenFiles {
  jsonPath: string;
  csvPath: string;
  qualityReportPath: string;
}

/** Write the JSON, CSV, and export_quality_report for one export run into `dir`. */
export async function writeExportFiles(
  io: FileIO,
  dir: string,
  notePath: string,
  manifest: TemplateManifest,
  records: PageRecord[],
  opts: { summary: ExportSummary; now?: Date },
): Promise<WrittenFiles> {
  const now = opts.now ?? new Date();
  const names = exportFileNames(notePath, now);
  const jsonPath = joinPath(dir, names.json);
  const csvPath = joinPath(dir, names.csv);
  const qualityReportPath = joinPath(dir, names.qualityReport);

  const meta = {
    notePath,
    exportedAt: now.toISOString(),
    pagesInNote: opts.summary.pagesInNote,
    cancelled: opts.summary.cancelled,
  };

  await io.mkdirp(dir);
  await io.writeText(jsonPath, toJson(manifest, records, meta));
  await io.writeText(csvPath, toCsv(manifest, records, { bom: CSV_BOM }));
  await io.writeText(qualityReportPath, toQualityReportJson(manifest, records, meta, opts.summary));

  return { jsonPath, csvPath, qualityReportPath };
}