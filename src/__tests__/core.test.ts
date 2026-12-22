import { denormalizeRect, fitPage, isUsableRect, normalizeRect, rectFromDrag } from '../core/geometry';
import { coerce, parseDate, parseNumber } from '../core/coerce';
import { csvCell, exportFileNames, fileStamp, noteBaseName, toCsv, toJson } from '../core/serialize';
import {
  isCustomTemplate,
  keyFromLabel,
  matchManifest,
  parseManifest,
  uniqueKey,
  validateManifest,
} from '../core/manifest';
import type { PageRecord, TemplateManifest } from '../types';

const MANTA = { width: 1920, height: 2560 };
const A5X = { width: 1404, height: 1872 };

function manifest(over: Partial<TemplateManifest> = {}): TemplateManifest {
  return {
    schemaVersion: 1,
    templateId: 'ctx-1',
    name: 'Context sheet',
    createdAt: '2026-11-21T00:00:00Z',
    updatedAt: '2026-11-21T00:00:00Z',
    templateMd5: 'abc123',
    templateName: 'context-sheet',
    referencePageSize: MANTA,
    fields: [
      { id: 'a', label: 'Context No.', exportKey: 'context_no', type: 'number', required: true,
        rectNorm: { left: 0.1, top: 0.1, right: 0.4, bottom: 0.15 } },
      { id: 'b', label: 'Description', exportKey: 'description', type: 'multiline', required: false,
        rectNorm: { left: 0.1, top: 0.2, right: 0.9, bottom: 0.5 } },
      { id: 'c', label: 'Finds?', exportKey: 'finds', type: 'checkbox', required: false,
        rectNorm: { left: 0.8, top: 0.1, right: 0.9, bottom: 0.15 } },
    ],
    ...over,
  };
}

describe('geometry', () => {
  it('round-trips a rectangle between pixels and fractions', () => {
    const px = { left: 192, top: 256, right: 960, bottom: 512 };
    const n = normalizeRect(px, MANTA);
    expect(n).toEqual({ left: 0.1, top: 0.1, right: 0.5, bottom: 0.2 });
    expect(denormalizeRect(n, MANTA)).toEqual(px);
  });

  it('scales the same fractions to a different page size', () => {
    const n = { left: 0.5, top: 0.5, right: 1, bottom: 1 };
    expect(denormalizeRect(n, MANTA)).toEqual({ left: 960, top: 1280, right: 1920, bottom: 2560 });
    expect(denormalizeRect(n, A5X)).toEqual({ left: 702, top: 936, right: 1404, bottom: 1872 });
  });

  it('never returns a rectangle outside the page or with zero area', () => {
    const r = denormalizeRect({ left: -0.2, top: 0.999999, right: 1.4, bottom: 1.2 }, MANTA);
    expect(r.left).toBe(0);
    expect(r.right).toBe(MANTA.width);
    expect(r.bottom).toBe(MANTA.height);
    expect(r.top).toBeLessThan(r.bottom);
    const tiny = denormalizeRect({ left: 0.5, top: 0.5, right: 0.5, bottom: 0.5 }, MANTA);
    expect(tiny.right - tiny.left).toBeGreaterThanOrEqual(1);
    expect(tiny.bottom - tiny.top).toBeGreaterThanOrEqual(1);
  });

  it('orders a drag drawn right-to-left and bottom-to-top', () => {
    const n = rectFromDrag({ x: 300, y: 400 }, { x: 100, y: 200 }, { width: 600, height: 800 });
    expect(n).toEqual({ left: 100 / 600, top: 200 / 800, right: 300 / 600, bottom: 400 / 800 });
  });

  it('rejects stray taps as fields', () => {
    const d = { width: 600, height: 800 };
    expect(isUsableRect(rectFromDrag({ x: 10, y: 10 }, { x: 14, y: 14 }, d), d)).toBe(false);
    expect(isUsableRect(rectFromDrag({ x: 10, y: 10 }, { x: 200, y: 60 }, d), d)).toBe(true);
  });

  it('fits a page into a box keeping the aspect ratio', () => {
    expect(fitPage(MANTA, 600, 1000)).toEqual({ width: 600, height: 800 });
    expect(fitPage(MANTA, 1000, 400)).toEqual({ width: 300, height: 400 });
  });
});

describe('coerce', () => {
  it('parses numbers and repairs digit look-alikes only when the result is numeric', () => {
    expect(parseNumber('42')).toBe(42);
    expect(parseNumber(' -3.5 ')).toBe(-3.5);
    expect(parseNumber('4O2')).toBe(402);
    expect(parseNumber('l5')).toBe(15);
    expect(parseNumber('1,5')).toBe(1.5);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });

  it('parses day-first dates in the common site formats', () => {
    expect(parseDate('03/04/25')).toBe('2025-04-03');
    expect(parseDate('3-4-2025')).toBe('2025-04-03');
    expect(parseDate('03.04.2025')).toBe('2025-04-03');
    expect(parseDate('2025-04-03')).toBe('2025-04-03');
    expect(parseDate('03/04/25', false)).toBe('2025-03-04');
    expect(parseDate('15/08/89')).toBe('1989-08-15');
  });

  it('rejects dates that do not exist', () => {
    expect(parseDate('31/02/25')).toBeNull();
    expect(parseDate('00/01/25')).toBeNull();
    expect(parseDate('hello')).toBeNull();
  });

  it('flags unparseable numbers and dates as unparsed rather than guessing', () => {
    expect(coerce('number', 'xyz')).toMatchObject({ value: null, status: 'unparsed' });
    expect(coerce('date', '??')).toMatchObject({ value: null, status: 'unparsed' });
    expect(coerce('number', '17')).toEqual({ value: 17, status: 'ok' });
  });

  it('keeps line breaks in multiline fields and flattens them in text fields', () => {
    expect(coerce('multiline', 'a  \r\nb\n').value).toBe('a\nb');
    expect(coerce('text', 'a\n b').value).toBe('a b');
    expect(coerce('text', '   ').value).toBeNull();
  });
});

describe('serialize', () => {
  const records: PageRecord[] = [
    {
      page: 2,
      pageSize: MANTA,
      fields: {
        context_no: { type: 'number', value: 42, raw: '42', status: 'ok' },
        description: { type: 'multiline', value: 'Mid-brown, silty "clay"\nfirm', raw: 'Mid-brown, silty "clay"\nfirm', status: 'ok' },
        finds: { type: 'checkbox', value: true, raw: '', status: 'ok' },
      },
    },
    {
      page: 3,
      pageSize: MANTA,
      fields: {
        context_no: { type: 'number', value: null, raw: 'x', status: 'unparsed' },
        description: { type: 'multiline', value: null, raw: '', status: 'empty' },
        finds: { type: 'checkbox', value: false, raw: '', status: 'ok' },
      },
    },
  ];

  it('quotes CSV cells per RFC 4180', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('l1\nl2')).toBe('"l1\nl2"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(false)).toBe('false');
    expect(csvCell(0)).toBe('0');
  });

  it('writes one row per page with audit columns, 1-based page numbers and CRLF', () => {
    const csv = toCsv(manifest(), records);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(
      'page,context_no,context_no_raw,context_no_status,description,description_raw,description_status,finds,finds_raw,finds_status',
    );
    expect(lines[1]).toBe(
      '3,42,42,ok,"Mid-brown, silty ""clay""\nfirm","Mid-brown, silty ""clay""\nfirm",ok,true,,ok',
    );
    expect(lines[2]).toBe('4,,x,unparsed,,,empty,false,,ok');
    expect(lines[3]).toBe('');
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('can omit audit columns and add a BOM for Excel', () => {
    const csv = toCsv(manifest(), records, { audit: false, bom: true });
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1).split('\r\n')[0]).toBe('page,context_no,description,finds');
  });

  it('fills missing fields as cancelled so columns stay aligned', () => {
    const partial: PageRecord[] = [{ page: 0, pageSize: MANTA, fields: {} }];
    expect(toCsv(manifest(), partial, { audit: true }).split('\r\n')[1]).toBe(
      '1,,,cancelled,,,cancelled,,,cancelled',
    );
  });

  it('writes JSON with provenance and keyed fields', () => {
    const doc = JSON.parse(
      toJson(manifest(), records, {
        notePath: '/storage/emulated/0/Note/Site/Ctx.note',
        exportedAt: '2026-11-21T14:02:11Z',
        pagesInNote: 9,
        cancelled: false,
      }),
    );
    expect(doc.schema).toBe('formcapture-export/1');
    expect(doc.template.fields.map((f: { key: string }) => f.key)).toEqual(['context_no', 'description', 'finds']);
    expect(doc.source).toMatchObject({ pagesInNote: 9, recordCount: 2, complete: true });
    expect(doc.records[0].page).toBe(3);
    expect(doc.records[0].fields.context_no).toEqual({ type: 'number', value: 42, raw: '42', status: 'ok' });
  });

  it('builds safe, timestamped file names', () => {
    expect(fileStamp(new Date(2026, 10, 21, 14, 2, 11))).toBe('20261121-140211');
    expect(noteBaseName('/storage/emulated/0/Note/Site 2026/Context #42:a.note')).toBe('Context _42_a');
    expect(exportFileNames('/n/Ctx.note', new Date(2026, 10, 21, 14, 2, 11))).toEqual({
      json: 'Ctx_20261121-140211.json',
      csv: 'Ctx_20261121-140211.csv',
    });
  });
});

describe('manifest helpers', () => {
  it('treats md5 0 and empty as system templates', () => {
    expect(isCustomTemplate({ name: 'x', md5: 0 })).toBe(false);
    expect(isCustomTemplate({ name: 'x', md5: '0' })).toBe(false);
    expect(isCustomTemplate({ name: 'x', md5: '' })).toBe(false);
    expect(isCustomTemplate(null)).toBe(false);
    expect(isCustomTemplate({ name: 'x', md5: 'abc123' })).toBe(true);
  });

  it('matches by md5 first, then by template name, never for system templates', () => {
    const a = manifest();
    const b = manifest({ templateId: 'photo', templateMd5: 'zzz', templateName: 'photo-register' });
    expect(matchManifest([a, b], { name: 'whatever', md5: 'zzz' })?.templateId).toBe('photo');
    expect(matchManifest([a, b], { name: 'context-sheet', md5: 'changed' })?.templateId).toBe('ctx-1');
    expect(matchManifest([a, b], { name: 'context-sheet', md5: 0 })).toBeNull();
    expect(matchManifest([a, b], { name: 'unknown', md5: 'nope' })).toBeNull();
  });

  it('derives clean unique keys from labels', () => {
    expect(keyFromLabel('Context No.')).toBe('context_no');
    expect(keyFromLabel('  Cut by / Cuts ')).toBe('cut_by_cuts');
    expect(keyFromLabel('Éléments (1)')).toBe('elements_1');
    expect(keyFromLabel('2nd find')).toBe('f_2nd_find');
    expect(keyFromLabel('???')).toBe('');
    expect(uniqueKey('date', ['date'])).toBe('date_2');
    expect(uniqueKey('date', ['date', 'date_2'])).toBe('date_3');
    expect(uniqueKey('', [])).toBe('field');
  });

  it('validates a manifest before it can be saved', () => {
    expect(validateManifest(manifest())).toEqual([]);
    const dup = manifest();
    dup.fields[1].exportKey = 'context_no';
    expect(validateManifest(dup).some(p => /used twice/.test(p.message))).toBe(true);
    expect(validateManifest(manifest({ name: ' ' })).length).toBeGreaterThan(0);
    expect(validateManifest(manifest({ fields: [] })).length).toBeGreaterThan(0);
    const bad = manifest();
    bad.fields[0].exportKey = '9bad key';
    expect(validateManifest(bad).some(p => /key must start/.test(p.message))).toBe(true);
    const out = manifest();
    out.fields[0].rectNorm = { left: 0.5, top: 0.5, right: 0.4, bottom: 0.9 };
    expect(validateManifest(out).some(p => /outside the page/.test(p.message))).toBe(true);
  });

  it('parses only well-formed v1 manifests', () => {
    expect(parseManifest(JSON.stringify(manifest()))?.templateId).toBe('ctx-1');
    expect(parseManifest('{"schemaVersion":2}')).toBeNull();
    expect(parseManifest('not json')).toBeNull();
  });
});

import { describeRaw, toStatus } from '../sdk/permissionValue';

describe('permission status parsing', () => {
  it('reads plain numbers, numeric strings, booleans and wrapped results', () => {
    expect(toStatus(2)).toBe(2);
    expect(toStatus(-1)).toBe(-1);
    expect(toStatus('1')).toBe(1);
    expect(toStatus(true)).toBe(1);
    expect(toStatus({ success: true, result: 2 })).toBe(2);
    expect(toStatus({ data: { value: 1 } })).toBe(1);
  });
  it('treats anything unrecognised as not granted', () => {
    expect(toStatus(undefined)).toBe(0);
    expect(toStatus(null)).toBe(0);
    expect(toStatus('yes')).toBe(0);
    expect(toStatus({})).toBe(0);
    expect(toStatus(NaN)).toBe(0);
  });
  it('describes errors and values for display', () => {
    expect(describeRaw(new Error('boom'))).toBe('threw Error: boom');
    expect(describeRaw({ a: 1 })).toBe('object {"a":1}');
    expect(describeRaw(undefined)).toBe('undefined');
  });
});
