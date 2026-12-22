/** Shared types for FormCapture. All rectangles are in page pixels unless the name ends in `Norm`. */

export type FieldType = 'text' | 'number' | 'date' | 'multiline' | 'checkbox';

export const FIELD_TYPES: FieldType[] = ['text', 'number', 'date', 'multiline', 'checkbox'];

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PageSize {
  width: number;
  height: number;
}

export interface FieldDef {
  /** Stable internal id (never shown). */
  id: string;
  /** Human label, as typed by the user in the designer. */
  label: string;
  /** Key used in JSON and as the CSV column name. Unique within a template. */
  exportKey: string;
  type: FieldType;
  required: boolean;
  /** Rectangle as fractions (0..1) of the page, top-left origin. */
  rectNorm: Rect;
}

export interface TemplateManifest {
  schemaVersion: 1;
  templateId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  /** md5 of the custom template image, from getNotePageTemplate. Never '0'. */
  templateMd5: string;
  /** Template name from getNotePageTemplate; fallback match key. */
  templateName: string;
  /** Page size when the fields were drawn (informational only). */
  referencePageSize: PageSize;
  fields: FieldDef[];
}

/** What getNotePageTemplate reports for a page. md5 is 0 / '0' for system templates. */
export interface TemplateInfo {
  name: string;
  md5: string | number;
}

export type FieldStatus =
  | 'ok'
  | 'empty'
  | 'ink_but_empty_result'
  | 'unparsed'
  | 'error'
  | 'cancelled';

export interface FieldResult {
  /** Parsed value: string, number, boolean or null. */
  value: string | number | boolean | null;
  /** Exactly what the recognizer returned ('' for empty boxes and checkboxes). */
  raw: string;
  type: FieldType;
  status: FieldStatus;
  /** Number of strokes/text boxes found in the rectangle. */
  elements?: number;
  /** Extra detail for error / unparsed / lasso warnings. */
  message?: string;
}

export interface PageRecord {
  /** Zero-based page index in the note. */
  page: number;
  pageSize: PageSize;
  fields: Record<string, FieldResult>;
}

export interface ExportSummary {
  pagesInNote: number;
  pagesMatched: number;
  records: number;
  cancelled: boolean;
  /** Fields needing a human look: ink_but_empty_result, unparsed, error, cancelled. */
  needsReview: number;
  warnings: string[];
}
