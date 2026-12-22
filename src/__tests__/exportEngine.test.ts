import {
  EMPTY_LASSO_CODES,
  ExportDeps,
  LassoElement,
  SdkError,
  TYPE_STROKE,
  TYPE_TEXT,
  previewCurrentPage,
  readField,
  runExport,
} from '../export/exportEngine';
import type { PageSize, Rect, TemplateInfo, TemplateManifest } from '../types';

const SIZE: PageSize = { width: 1000, height: 2000 };

function manifest(): TemplateManifest {
  return {
    schemaVersion: 1,
    templateId: 't',
    name: 'T',
    createdAt: '',
    updatedAt: '',
    templateMd5: 'FORM',
    templateName: 'form',
    referencePageSize: SIZE,
    fields: [
      { id: '1', label: 'Number', exportKey: 'num', type: 'number', required: true,
        rectNorm: { left: 0.1, top: 0.1, right: 0.3, bottom: 0.2 } },
      { id: '2', label: 'Notes', exportKey: 'notes', type: 'multiline', required: false,
        rectNorm: { left: 0.1, top: 0.3, right: 0.9, bottom: 0.6 } },
      { id: '3', label: 'Tick', exportKey: 'tick', type: 'checkbox', required: false,
        rectNorm: { left: 0.8, top: 0.1, right: 0.9, bottom: 0.15 } },
    ],
  };
}

const stroke = (id: string): LassoElement => ({ uuid: id, type: TYPE_STROKE });
const textBox = (id: string, text: string): LassoElement => ({ uuid: id, type: TYPE_TEXT, textBox: { textContentFull: text } });

interface World {
  templates: Array<TemplateInfo | 'throw'>;
  sizes?: PageSize[];
  /** page -> field key -> ink + recognizer output */
  ink: Record<number, Record<string, { elements: LassoElement[]; ocr?: string[] }>>;
  current: number;
  /** Mimic the device: lassoElements resolves false for a rectangle with no entry in `ink`. */
  blankIsFalse?: boolean;
}

/** A scripted fake device. Tracks which page is "open" and which rectangle was lassoed last. */
function fakeDeps(w: World) {
  const calls: string[] = [];
  const recycled: string[] = [];
  let page = w.current;
  let lastRect: Rect | null = null;
  const ocrCounts: Record<string, number> = {};
  const m = manifest();

  const fieldAt = (r: Rect): string => {
    const size = w.sizes?.[page] ?? SIZE;
    for (const f of m.fields) {
      if (Math.round(f.rectNorm.left * size.width) === r.left && Math.round(f.rectNorm.top * size.height) === r.top) {
        return f.exportKey;
      }
    }
    throw new Error(`unexpected rect ${JSON.stringify(r)} on page ${page}`);
  };

  const deps: ExportDeps = {
    saveNote: async () => { calls.push('save'); },
    getCurrentPage: async () => page,
    getPageCount: async () => w.templates.length,
    getTemplate: async p => {
      const t = w.templates[p];
      if (t === 'throw') { throw new SdkError('getNotePageTemplate', 'boom', 99); }
      return t;
    },
    getPageSize: async p => w.sizes?.[p] ?? SIZE,
    jumpToPage: async p => { calls.push(`jump:${p}`); page = p; },
    lasso: async r => {
      lastRect = r; calls.push('lasso');
      // Real device: success with result false when the rectangle holds nothing.
      return w.blankIsFalse ? Boolean(w.ink[page]?.[fieldAt(r)]) : true;
    },
    getLassoElements: async () => {
      const key = fieldAt(lastRect as Rect);
      const entry = w.ink[page]?.[key];
      if (!entry) { throw new SdkError('getLassoElements', 'no lasso', 1701); }
      return entry.elements;
    },
    recognize: async elements => {
      const key = fieldAt(lastRect as Rect);
      const k = `${page}:${key}`;
      const n = (ocrCounts[k] = (ocrCounts[k] ?? 0) + 1);
      calls.push(`ocr:${k}`);
      const script = w.ink[page][key].ocr ?? [];
      expect(elements.every(e => e.type === TYPE_STROKE)).toBe(true);
      return script[Math.min(n - 1, script.length - 1)] ?? '';
    },
    recycle: async el => { recycled.push(el.uuid); },
    clearLasso: async () => { calls.push('clearLasso'); },
    cancelRecognize: async () => { calls.push('cancelRecognize'); },
  };
  return { deps, calls, recycled, ocrCounts };
}

const FORM: TemplateInfo = { name: 'form', md5: 'FORM' };
const OTHER: TemplateInfo = { name: 'sketch', md5: 'OTHER' };
const SYSTEM: TemplateInfo = { name: 'Blank', md5: 0 };

afterEach(() => EMPTY_LASSO_CODES.clear());

describe('runExport page walk', () => {
  it('saves first, visits only matching pages, restores the starting page and clears the lasso', async () => {
    const { deps, calls } = fakeDeps({
      current: 4,
      templates: [SYSTEM, FORM, OTHER, FORM, FORM],
      ink: {
        1: { num: { elements: [stroke('a')], ocr: ['42'] }, notes: { elements: [stroke('b')], ocr: ['silty clay'] }, tick: { elements: [stroke('t')] } },
        3: { num: { elements: [stroke('c')], ocr: ['7'] }, notes: { elements: [stroke('d')], ocr: ['x'] }, tick: { elements: [stroke('u')] } },
        4: { num: { elements: [stroke('e')], ocr: ['9'] }, notes: { elements: [stroke('f')], ocr: ['y'] }, tick: { elements: [stroke('v')] } },
      },
    });
    const { records, summary } = await runExport(manifest(), deps);

    expect(calls[0]).toBe('save');
    expect(records.map(r => r.page)).toEqual([1, 3, 4]);
    expect(records[0].fields.num).toMatchObject({ value: 42, raw: '42', status: 'ok' });
    expect(records[0].fields.notes).toMatchObject({ value: 'silty clay', status: 'ok' });
    expect(records[0].fields.tick).toMatchObject({ value: true, status: 'ok' });
    expect(summary).toMatchObject({ pagesInNote: 5, pagesMatched: 3, records: 3, cancelled: false, needsReview: 0 });
    const jumps = calls.filter(c => c.startsWith('jump:'));
    // 1 -> 3 -> 4, then the export ends on page 4, which is where it started: no extra restore jump.
    expect(jumps).toEqual(['jump:1', 'jump:3', 'jump:4']);
    expect(calls[calls.length - 1]).toBe('clearLasso');
  });

  it('uses each page\'s own size when converting field rectangles', async () => {
    const big: PageSize = { width: 2000, height: 4000 };
    const { deps } = fakeDeps({
      current: 0,
      templates: [FORM, FORM],
      sizes: [SIZE, big],
      ink: {
        0: { num: { elements: [stroke('a')], ocr: ['1'] }, notes: { elements: [] }, tick: { elements: [] } },
        1: { num: { elements: [stroke('b')], ocr: ['2'] }, notes: { elements: [] }, tick: { elements: [] } },
      },
    });
    const { records } = await runExport(manifest(), deps);
    expect(records.map(r => r.pageSize)).toEqual([SIZE, big]);
    expect(records.map(r => r.fields.num.value)).toEqual([1, 2]);
  });

  it('skips a page whose template cannot be read and says so', async () => {
    const { deps } = fakeDeps({
      current: 0,
      templates: [FORM, 'throw', FORM],
      ink: {
        0: { num: { elements: [] }, notes: { elements: [] }, tick: { elements: [] } },
        2: { num: { elements: [] }, notes: { elements: [] }, tick: { elements: [] } },
      },
    });
    const { records, summary } = await runExport(manifest(), deps);
    expect(records.map(r => r.page)).toEqual([0, 2]);
    expect(summary.warnings.some(w => w.startsWith('Page 2:') && /template/.test(w))).toBe(true);
  });

  it('reports required fields left blank', async () => {
    const { deps } = fakeDeps({
      current: 0,
      templates: [FORM],
      ink: { 0: { num: { elements: [] }, notes: { elements: [stroke('n')], ocr: ['ok'] }, tick: { elements: [] } } },
    });
    const { summary } = await runExport(manifest(), deps);
    expect(summary.needsReview).toBe(1);
    expect(summary.warnings).toContain('Page 1: required field "Number" is empty.');
  });
});

describe('cancel', () => {
  it('stops between pages, marks the unread fields cancelled, cancels recognition and restores the page', async () => {
    const { deps, calls } = fakeDeps({
      current: 0,
      templates: [FORM, FORM, FORM],
      ink: {
        0: { num: { elements: [stroke('a')], ocr: ['1'] }, notes: { elements: [] }, tick: { elements: [] } },
        1: { num: { elements: [stroke('b')], ocr: ['2'] }, notes: { elements: [] }, tick: { elements: [] } },
        2: { num: { elements: [stroke('c')], ocr: ['3'] }, notes: { elements: [] }, tick: { elements: [] } },
      },
    });
    let reads = 0;
    const { records, summary } = await runExport(manifest(), deps, {
      // Cancel once the first field of page 2 has been requested.
      onProgress: p => { if (p.phase === 'reading') { reads += 1; } },
      shouldCancel: () => reads >= 4,
    });
    expect(summary.cancelled).toBe(true);
    expect(records.length).toBe(2);
    expect(records[0].fields.num.status).toBe('ok');
    expect(records[1].fields.num.status).toBe('ok');
    // Cancelled after the first field of page 2 was read: the other two are marked, not silently dropped.
    expect(records[1].fields.notes.status).toBe('cancelled');
    expect(records[1].fields.tick.status).toBe('cancelled');
    expect(summary.needsReview).toBe(2);
    expect(calls).toContain('cancelRecognize');
    expect(calls.slice(-1)).toEqual(['jump:0']);
  });
});

describe('readField', () => {
  const f = manifest().fields;

  it('retries an empty recognition once and succeeds if the retry works', async () => {
    const { deps, ocrCounts } = fakeDeps({
      current: 0, templates: [FORM],
      ink: { 0: { num: { elements: [stroke('a')], ocr: ['', '17'] }, notes: { elements: [] }, tick: { elements: [] } } },
    });
    const r = await readField(f[0], SIZE, deps);
    expect(r).toMatchObject({ value: 17, raw: '17', status: 'ok' });
    expect(ocrCounts['0:num']).toBe(2);
  });

  it('reports ink with an empty result as suspect, not blank', async () => {
    const { deps, ocrCounts } = fakeDeps({
      current: 0, templates: [FORM],
      ink: { 0: { num: { elements: [stroke('a')], ocr: ['', ''] }, notes: { elements: [] }, tick: { elements: [] } } },
    });
    const r = await readField(f[0], SIZE, deps);
    expect(r.status).toBe('ink_but_empty_result');
    expect(r.value).toBeNull();
    expect(ocrCounts['0:num']).toBe(2);
  });

  it('keeps the raw text when it cannot be parsed', async () => {
    const { deps } = fakeDeps({
      current: 0, templates: [FORM],
      ink: { 0: { num: { elements: [stroke('a')], ocr: ['??'] }, notes: { elements: [] }, tick: { elements: [] } } },
    });
    expect(await readField(f[0], SIZE, deps)).toMatchObject({ value: null, raw: '??', status: 'unparsed' });
  });

  it('releases every element it was given, strokes and others', async () => {
    const { deps, recycled } = fakeDeps({
      current: 0, templates: [FORM],
      ink: { 0: { num: { elements: [stroke('a'), stroke('b'), { uuid: 'title', type: 100 }], ocr: ['5'] }, notes: { elements: [] }, tick: { elements: [] } } },
    });
    await readField(f[0], SIZE, deps);
    expect(recycled.sort()).toEqual(['a', 'b', 'title']);
  });

  it('reads typed text boxes directly without calling the recognizer', async () => {
    const { deps, ocrCounts } = fakeDeps({
      current: 0, templates: [FORM],
      ink: { 0: { num: { elements: [] }, notes: { elements: [textBox('t', ' typed note ')] }, tick: { elements: [] } } },
    });
    const r = await readField(f[1], SIZE, deps);
    expect(r).toMatchObject({ value: 'typed note', raw: 'typed note', status: 'ok' });
    expect(ocrCounts['0:notes']).toBeUndefined();
  });

  it('treats any ink in a checkbox as ticked and no ink as empty', async () => {
    const { deps, ocrCounts } = fakeDeps({
      current: 0, templates: [FORM],
      ink: { 0: { num: { elements: [] }, notes: { elements: [] }, tick: { elements: [stroke('x')] } } },
    });
    expect(await readField(f[2], SIZE, deps)).toMatchObject({ value: true, status: 'ok', elements: 1 });
    expect(ocrCounts['0:tick']).toBeUndefined();
  });

  it('exports an unticked checkbox as false (ok), not as missing data', async () => {
    const { deps } = fakeDeps({
      current: 0, templates: [FORM],
      ink: { 0: { num: { elements: [] }, notes: { elements: [] }, tick: { elements: [] } } },
    });
    expect(await readField(f[2], SIZE, deps)).toMatchObject({ value: false, status: 'ok', elements: 0 });
  });

  it('reports a lasso-read failure as an error until its code is known to mean "empty"', async () => {
    const world: World = {
      current: 0, templates: [FORM],
      ink: { 0: { notes: { elements: [] }, tick: { elements: [] } } }, // no entry for num -> getLassoElements throws code 1701
    };
    const first = await readField(f[0], SIZE, fakeDeps(world).deps);
    expect(first.status).toBe('error');
    expect(first.message).toMatch(/1701/);

    EMPTY_LASSO_CODES.add(1701);
    const second = await readField(f[0], SIZE, fakeDeps(world).deps);
    expect(second).toMatchObject({ status: 'empty', value: null, elements: 0 });
  });

  it('turns a thrown recognizer error into an error result and still recycles', async () => {
    const { deps, recycled } = fakeDeps({
      current: 0, templates: [FORM],
      ink: { 0: { num: { elements: [stroke('a')], ocr: ['1'] }, notes: { elements: [] }, tick: { elements: [] } } },
    });
    deps.recognize = async () => { throw new SdkError('recognizeElements', 'timeout', 5); };
    const r = await readField(f[0], SIZE, deps);
    expect(r.status).toBe('error');
    expect(r.message).toMatch(/timeout/);
    expect(recycled).toEqual(['a']);
  });
});

describe('navigation and blank fields', () => {
  it('does not jump to the page already showing, and returns to the start page when it ends elsewhere', async () => {
    const ink = { num: { elements: [stroke('a')], ocr: ['1'] }, notes: { elements: [] }, tick: { elements: [] } };
    const { deps, calls } = fakeDeps({ current: 0, templates: [FORM, OTHER, FORM], ink: { 0: ink, 2: ink } });
    await runExport(manifest(), deps);
    expect(calls.filter(c => c.startsWith('jump:'))).toEqual(['jump:2', 'jump:0']);
  });

  it('treats a lasso that selects nothing as a blank field, not an error', async () => {
    const { deps } = fakeDeps({
      current: 0, templates: [FORM], blankIsFalse: true,
      ink: { 0: { num: { elements: [stroke('a')], ocr: ['5'] } } }, // notes and tick are untouched
    });
    const { records, summary } = await runExport(manifest(), deps);
    expect(records[0].fields.num).toMatchObject({ value: 5, status: 'ok' });
    expect(records[0].fields.notes).toMatchObject({ value: null, status: 'empty' });
    expect(records[0].fields.tick).toMatchObject({ value: false, status: 'ok' });
    expect(summary.needsReview).toBe(0);
  });

  it('puts the actual error text in the summary, most common first', async () => {
    const { deps } = fakeDeps({ current: 0, templates: [FORM], ink: { 0: {} } });
    deps.lasso = async () => { throw new SdkError('lassoElements', 'page not ready', 7); };
    const { summary } = await runExport(manifest(), deps);
    expect(summary.needsReview).toBe(3);
    expect(summary.warnings[0]).toMatch(/^3× error: Select failed: lassoElements: page not ready \(code 7\)/);
  });
});

describe('previewCurrentPage', () => {
  it('reads only the open page, does not navigate, and clears the lasso', async () => {
    const { deps, calls } = fakeDeps({
      current: 2, templates: [SYSTEM, FORM, FORM],
      ink: { 2: { num: { elements: [stroke('a')], ocr: ['8'] }, notes: { elements: [] }, tick: { elements: [] } } },
    });
    const { record } = await previewCurrentPage(manifest(), deps);
    expect(record?.page).toBe(2);
    expect(record?.fields.num.value).toBe(8);
    expect(calls.some(c => c.startsWith('jump:'))).toBe(false);
    expect(calls.slice(-1)).toEqual(['clearLasso']);
  });

  it('declines a page that uses a different template', async () => {
    const { deps } = fakeDeps({ current: 0, templates: [OTHER], ink: {} });
    const res = await previewCurrentPage(manifest(), deps);
    expect(res.record).toBeNull();
    expect(res.message).toMatch(/does not use the template/);
  });
});
