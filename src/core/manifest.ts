import type { FieldDef, FieldType, TemplateInfo, TemplateManifest } from '../types';
import { FIELD_TYPES } from '../types';

/** getNotePageTemplate reports md5 = 0 (number or string) for system templates and for blank pages. */
export function isCustomTemplate(tpl: TemplateInfo | null | undefined): tpl is TemplateInfo {
  if (!tpl) {
    return false;
  }
  const md5 = String(tpl.md5 ?? '').trim();
  return md5 !== '' && md5 !== '0';
}

/** Find the manifest for a page's template: md5 first, template name as fallback. */
export function matchManifest(
  manifests: TemplateManifest[],
  tpl: TemplateInfo | null | undefined,
): TemplateManifest | null {
  if (!isCustomTemplate(tpl)) {
    return null;
  }
  const md5 = String(tpl.md5);
  const byMd5 = manifests.find(m => m.templateMd5 === md5);
  if (byMd5) {
    return byMd5;
  }
  const byName = manifests.find(m => m.templateName !== '' && m.templateName === tpl.name);
  return byName ?? null;
}

/** True when a page uses the template this manifest was designed for. */
export function pageMatchesManifest(tpl: TemplateInfo | null | undefined, m: TemplateManifest): boolean {
  return matchManifest([m], tpl) !== null;
}

/** "Context No." -> "context_no". Letters and digits only, lowercase, underscores between words. */
export function keyFromLabel(label: string): string {
  const k = label
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return /^[0-9]/.test(k) ? `f_${k}` : k;
}

/** Make a key unique among existing keys by appending _2, _3, ... */
export function uniqueKey(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const root = base === '' ? 'field' : base;
  if (!used.has(root)) {
    return root;
  }
  let n = 2;
  while (used.has(`${root}_${n}`)) {
    n += 1;
  }
  return `${root}_${n}`;
}

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Export keys become JSON keys and CSV column names, so keep them simple and portable. */
export const isValidKey = (k: string): boolean => KEY_RE.test(k);

export interface Problem {
  field?: string;
  message: string;
}

/** Validation run before a template can be saved. */
export function validateManifest(m: TemplateManifest): Problem[] {
  const problems: Problem[] = [];
  if (m.name.trim() === '') {
    problems.push({ message: 'Give the template a name.' });
  }
  if (m.fields.length === 0) {
    problems.push({ message: 'Draw at least one field.' });
  }
  const seen = new Set<string>();
  for (const f of m.fields) {
    const label = f.label.trim() || f.exportKey || '(unnamed)';
    if (!isValidKey(f.exportKey)) {
      problems.push({
        field: f.id,
        message: `"${label}": key must start with a letter or _ and use only letters, digits and _.`,
      });
    }
    if (seen.has(f.exportKey)) {
      problems.push({ field: f.id, message: `"${label}": key "${f.exportKey}" is used twice.` });
    }
    seen.add(f.exportKey);
    if (!FIELD_TYPES.includes(f.type)) {
      problems.push({ field: f.id, message: `"${label}": unknown type.` });
    }
    const r = f.rectNorm;
    if (!(r.right > r.left && r.bottom > r.top && r.left >= 0 && r.top >= 0 && r.right <= 1 && r.bottom <= 1)) {
      problems.push({ field: f.id, message: `"${label}": rectangle is outside the page.` });
    }
  }
  return problems;
}

let idCounter = 0;
/** Short unique-enough id. Not cryptographic; collisions only matter within one template. */
export function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function templateIdFromName(name: string): string {
  const slug = keyFromLabel(name).replace(/_/g, '-') || 'template';
  return `${slug}-${Date.now().toString(36)}`;
}

export function newField(label: string, type: FieldType, key: string, rectNorm: FieldDef['rectNorm']): FieldDef {
  return { id: newId('fld'), label, exportKey: key, type, required: false, rectNorm };
}

/** JSON.parse a stored manifest and reject anything that is not a usable v1 manifest. */
export function parseManifest(text: string): TemplateManifest | null {
  try {
    const m = JSON.parse(text) as Partial<TemplateManifest>;
    if (
      m &&
      m.schemaVersion === 1 &&
      typeof m.templateId === 'string' &&
      typeof m.templateMd5 === 'string' &&
      Array.isArray(m.fields)
    ) {
      return m as TemplateManifest;
    }
    return null;
  } catch {
    return null;
  }
}
