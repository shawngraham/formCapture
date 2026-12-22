import { joinPath, type FileIO } from '../io/fileIO';
import { parseManifest } from '../core/manifest';
import type { TemplateManifest } from '../types';

export interface SaveOutcome {
  primaryOk: boolean;
  backupOk: boolean;
}

const fileName = (templateId: string): string => `${templateId}.json`;

/**
 * Template manifests live in two places: the plugin's private directory (primary) and a backup
 * folder under MyStyle. Whether private files survive an uninstall is undocumented, and losing a
 * field map means redrawing every form, so each save writes both and each load restores from the
 * backup when the primary copy is missing or older.
 *
 * Templates are never deleted by the plugin (no FILE:DELETE permission is requested); saving again
 * under the same templateId replaces the old copy.
 */
export class ManifestStore {
  constructor(
    private readonly io: FileIO,
    private readonly primaryDir: string | null,
    private readonly backupDir: string | null,
  ) {}

  private async readDirManifests(dir: string | null): Promise<TemplateManifest[]> {
    if (!dir) {
      return [];
    }
    let names: string[];
    try {
      names = await this.io.listNames(dir);
    } catch {
      return [];
    }
    const out: TemplateManifest[] = [];
    for (const n of names) {
      if (!n.endsWith('.json')) {
        continue;
      }
      try {
        const m = parseManifest(await this.io.readText(joinPath(dir, n)));
        if (m) {
          out.push(m);
        }
      } catch {
        // An unreadable file is skipped; the other copy may still be good.
      }
    }
    return out;
  }

  /** All known manifests. The newer of the primary and backup copy wins; a missing primary is restored. */
  async list(): Promise<TemplateManifest[]> {
    const primary = await this.readDirManifests(this.primaryDir);
    const backup = await this.readDirManifests(this.backupDir);

    const byId = new Map<string, TemplateManifest>();
    for (const m of primary) {
      byId.set(m.templateId, m);
    }
    for (const b of backup) {
      const p = byId.get(b.templateId);
      if (!p || (b.updatedAt ?? '') > (p.updatedAt ?? '')) {
        byId.set(b.templateId, b);
        // Restore into the primary location, best effort.
        if (this.primaryDir) {
          await this.writeOne(this.primaryDir, b).catch(() => undefined);
        }
      }
    }
    return [...byId.values()];
  }

  private async writeOne(dir: string, m: TemplateManifest): Promise<void> {
    await this.io.mkdirp(dir);
    await this.io.writeText(joinPath(dir, fileName(m.templateId)), JSON.stringify(m, null, 2));
  }

  /** Write to both locations. Throws only if neither write worked. */
  async save(m: TemplateManifest): Promise<SaveOutcome> {
    const stamped: TemplateManifest = { ...m, updatedAt: new Date().toISOString() };
    let primaryOk = false;
    let backupOk = false;
    let lastError: unknown = null;

    if (this.primaryDir) {
      try {
        await this.writeOne(this.primaryDir, stamped);
        primaryOk = true;
      } catch (e) {
        lastError = e;
      }
    }
    if (this.backupDir) {
      try {
        await this.writeOne(this.backupDir, stamped);
        backupOk = true;
      } catch (e) {
        lastError = e;
      }
    }
    if (!primaryOk && !backupOk) {
      throw new Error(
        `Could not save the template${lastError instanceof Error ? `: ${lastError.message}` : '.'}`,
      );
    }
    return { primaryOk, backupOk };
  }
}
