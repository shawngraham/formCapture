import type { FileIO } from '../io/fileIO';
import { ManifestStore } from '../store/manifestStore';
import { writeExportFiles } from '../io/exporter';
import type { PageRecord, TemplateManifest } from '../types';

/** In-memory file system implementing FileIO. `failWrites` lists path prefixes whose writes throw. */
function memIO(failWrites: string[] = []) {
  const files = new Map<string, string>();
  const dirs = new Set<string>();
  const io: FileIO = {
    exists: async p => files.has(p) || dirs.has(p),
    mkdirp: async p => {
      if (failWrites.some(f => p.startsWith(f))) { throw new Error('read-only'); }
      dirs.add(p);
    },
    readText: async p => {
      const t = files.get(p);
      if (t === undefined) { throw new Error(`ENOENT ${p}`); }
      return t;
    },
    writeText: async (p, t) => {
      if (failWrites.some(f => p.startsWith(f))) { throw new Error('read-only'); }
      files.set(p, t);
    },
    listNames: async d => {
      const prefix = `${d.replace(/\/+$/, '')}/`;
      return [...files.keys()].filter(k => k.startsWith(prefix) && !k.slice(prefix.length).includes('/')).map(k => k.slice(prefix.length));
    },
  };
  return { io, files, dirs };
}

const manifest = (over: Partial<TemplateManifest> = {}): TemplateManifest => ({
  schemaVersion: 1,
  templateId: 'ctx-1',
  name: 'Context sheet',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  templateMd5: 'abc',
  templateName: 'ctx',
  referencePageSize: { width: 1920, height: 2560 },
  fields: [
    { id: 'a', label: 'No', exportKey: 'no', type: 'number', required: false, rectNorm: { left: 0.1, top: 0.1, right: 0.2, bottom: 0.2 } },
  ],
  ...over,
});

describe('ManifestStore', () => {
  it('saves to both locations and lists the template back', async () => {
    const { io, files } = memIO();
    const store = new ManifestStore(io, '/priv/templates', '/sd/MyStyle/FormCapture');
    expect(await store.save(manifest())).toEqual({ primaryOk: true, backupOk: true });
    expect(files.has('/priv/templates/ctx-1.json')).toBe(true);
    expect(files.has('/sd/MyStyle/FormCapture/ctx-1.json')).toBe(true);
    const list = await store.list();
    expect(list.map(m => m.templateId)).toEqual(['ctx-1']);
  });

  it('restores a template into the private directory when only the backup survives', async () => {
    const { io, files } = memIO();
    const first = new ManifestStore(io, '/priv/templates', '/sd/MyStyle/FormCapture');
    await first.save(manifest());
    files.delete('/priv/templates/ctx-1.json'); // e.g. plugin reinstalled, private dir wiped

    const store = new ManifestStore(io, '/priv/templates', '/sd/MyStyle/FormCapture');
    const list = await store.list();
    expect(list.map(m => m.templateId)).toEqual(['ctx-1']);
    expect(files.has('/priv/templates/ctx-1.json')).toBe(true);
  });

  it('prefers the newer copy when primary and backup disagree', async () => {
    const { io, files } = memIO();
    files.set('/priv/templates/ctx-1.json', JSON.stringify(manifest({ name: 'old', updatedAt: '2026-01-01T00:00:00Z' })));
    files.set('/sd/MyStyle/FormCapture/ctx-1.json', JSON.stringify(manifest({ name: 'new', updatedAt: '2026-06-01T00:00:00Z' })));
    const list = await new ManifestStore(io, '/priv/templates', '/sd/MyStyle/FormCapture').list();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('new');
  });

  it('succeeds with a warning outcome when only one location is writable, and throws when neither is', async () => {
    const backupBlocked = memIO(['/sd']);
    const s1 = new ManifestStore(backupBlocked.io, '/priv/templates', '/sd/MyStyle/FormCapture');
    expect(await s1.save(manifest())).toEqual({ primaryOk: true, backupOk: false });

    const bothBlocked = memIO(['/priv', '/sd']);
    const s2 = new ManifestStore(bothBlocked.io, '/priv/templates', '/sd/MyStyle/FormCapture');
    await expect(s2.save(manifest())).rejects.toThrow(/Could not save the template/);
  });

  it('works with no private directory and ignores junk files', async () => {
    const { io, files } = memIO();
    files.set('/sd/MyStyle/FormCapture/notes.txt', 'hello');
    files.set('/sd/MyStyle/FormCapture/broken.json', '{not json');
    const store = new ManifestStore(io, null, '/sd/MyStyle/FormCapture');
    expect(await store.save(manifest())).toEqual({ primaryOk: false, backupOk: true });
    expect((await store.list()).map(m => m.templateId)).toEqual(['ctx-1']);
  });

  it('stamps updatedAt on every save', async () => {
    const { io } = memIO();
    const store = new ManifestStore(io, '/priv/templates', null);
    await store.save(manifest({ updatedAt: '2000-01-01T00:00:00Z' }));
    const [m] = await store.list();
    expect(m.updatedAt > '2026-01-01').toBe(true);
  });
});

describe('writeExportFiles', () => {
  const records: PageRecord[] = [
    { page: 0, pageSize: { width: 1920, height: 2560 }, fields: { no: { type: 'number', value: 5, raw: '5', status: 'ok' } } },
  ];

  it('writes a parseable JSON file and a CSV file with BOM, named from the note and timestamp', async () => {
    const { io, files } = memIO();
    const out = await writeExportFiles(io, '/sd/EXPORT', '/sd/Note/Site/Ctx.note', manifest(), records, {
      pagesInNote: 3,
      cancelled: false,
      now: new Date(2026, 10, 21, 14, 2, 11),
    });
    expect(out).toEqual({
      jsonPath: '/sd/EXPORT/Ctx_20261121-140211.json',
      csvPath: '/sd/EXPORT/Ctx_20261121-140211.csv',
    });
    const json = JSON.parse(files.get(out.jsonPath) as string);
    expect(json.records[0].fields.no.value).toBe(5);
    expect(json.source.pagesInNote).toBe(3);
    const csv = files.get(out.csvPath) as string;
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe('page,no,no_raw,no_status\r\n1,5,5,ok\r\n');
  });

  it('does not overwrite an earlier export made at a different time', async () => {
    const { io, files } = memIO();
    const base = { pagesInNote: 1, cancelled: false };
    await writeExportFiles(io, '/e', '/n/A.note', manifest(), records, { ...base, now: new Date(2026, 0, 1, 9, 0, 0) });
    await writeExportFiles(io, '/e', '/n/A.note', manifest(), records, { ...base, now: new Date(2026, 0, 1, 9, 0, 1) });
    expect([...files.keys()].filter(k => k.endsWith('.json'))).toHaveLength(2);
  });

  it('propagates a write failure instead of reporting success', async () => {
    const { io } = memIO(['/e']);
    await expect(
      writeExportFiles(io, '/e', '/n/A.note', manifest(), records, { pagesInNote: 1, cancelled: false }),
    ).rejects.toThrow(/read-only/);
  });
});
